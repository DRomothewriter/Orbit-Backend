import User from '../users/user.model';
import { logUserAction } from '../../services/activityLogger.service';
import Status from '../interfaces/Status';
import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import {
	sendAuthEmail,
	generateVerificationCode,
	generateResetToken,
} from '../middlewares/mail';
import { OAuth2Client } from 'google-auth-library';
import {
	getRandomAstronomicalAvatar,
	isGoogleHostedAvatar,
} from '../shared/defaultAvatars';

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);


const sanitizeUser = (user: any) => {
	const obj = typeof user?.toObject === 'function' ? user.toObject() : { ...user };
	delete obj.password;
	delete obj.verificationCode;
	delete obj.resetPasswordToken;
	delete obj.resetPasswordExpiry;
	return obj;
};

export const login = async (req: Request, res: Response) => {
	const { email, password } = req.body;
	if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Email and password are required' });
	}
	try {
		const user = await User.findOne({ email: String(email) }).select('+password');
		if (!user || !user.password)
			return res
				.status(Status.UNAUTHORIZED)
				.json({ error: 'Invalid credentials' });
		const isValid = await bcrypt.compare(password, user.password);
		if (!isValid)
			return res
				.status(Status.UNAUTHORIZED)
				.json({ error: 'Invalid credentials' });

		if (!user.isVerified) {
			return res.status(Status.FORBIDDEN).json({
				error:
					'Email no verificado. Por favor verifica tu correo antes de iniciar sesión.',
			});
		}
		const token = jwt.sign(
			{ id: user._id, email: user.email },
			process.env.JWT_SECRET,
			{ expiresIn: '24h' }
		);
		const loginActor = String(user.username || user.email || user._id);
		void logUserAction({
			action: 'user_login',
			actor: loginActor,
			message: `usuario "${loginActor}" inició sesión`,
			metadata: { userId: String(user._id) },
		});
		return res.status(Status.SUCCESS).json({ token: token, user: sanitizeUser(user) });
	} catch (e) {
		return res
			.status(Status.INTERNAL_ERROR)
			.json({ error: 'Database error', e });
	}
};

export const google = async (req: Request, res: Response) => {
	const { idToken } = req.body;
	try {
		const ticket = await client.verifyIdToken({
			idToken,
			audience: process.env.GOOGLE_CLIENT_ID,
		});
		const payload = ticket.getPayload();

		let user = await User.findOne({ email: payload?.email });
		if (!user) {
			user = await User.create({
				email: payload?.email,
				username: payload?.name,
				profileImgUrl: getRandomAstronomicalAvatar(),
				isVerified: true,
			});
		} else {
			let shouldSave = false;
			if (!user.isVerified) {
				user.isVerified = true;
				user.password = undefined;
				user.verificationCode = undefined;
				user.resetPasswordToken = undefined;
				user.resetPasswordExpiry = undefined;
				shouldSave = true;
			}

			if (!user.profileImgUrl || isGoogleHostedAvatar(user.profileImgUrl)) {
				user.profileImgUrl = getRandomAstronomicalAvatar();
				shouldSave = true;
			}

			if (shouldSave) {
				await user.save();
			}
		}

		const token = jwt.sign(
			{ id: user._id, email: user.email },
			process.env.JWT_SECRET,
			{ expiresIn: '1d' }
		);
		return res.status(Status.SUCCESS).json({ token, user: sanitizeUser(user) });
	} catch (err) {
		console.error('[Google Auth Error]:', err);
		return res
			.status(Status.UNAUTHORIZED)
			.json({ error: 'Token de Google inválido:' + err });
	}
};
export const signup = async (req: Request, res: Response) => {
	const { name, email, password } = req.body;
	try {
		const exists = await User.findOne({ email });
		if (exists)
			return res.status(Status.CONFLICT).json({ error: 'User already exists' });

		const hashedPassword = await bcrypt.hash(password, 10);
		const verificationCode = generateVerificationCode();

		const newUser = new User({
			username: name,
			email,
			password: hashedPassword,
			profileImgUrl: getRandomAstronomicalAvatar(),
			verificationCode,
			isVerified: false,
		});

		await newUser.save();

		// Enviar correo de verificación
		const emailSent = await sendAuthEmail({
			userEmail: email,
			userName: name,
			code: verificationCode,
			type: 'verification',
		});

		if (!emailSent) {
			// Email sending failed - could implement logging here
		}

		return res.status(Status.CREATED).json({
			message:
				'Usuario creado exitosamente. Revisa tu correo para verificar tu cuenta.',
			user: {
				id: newUser._id,
				username: newUser.username,
				email: newUser.email,
				isVerified: newUser.isVerified,
			},
			emailSent,
		});
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};

export const verifyEmail = async (req: Request, res: Response) => {
	const { email, code } = req.body;
	if (typeof email !== 'string' || typeof code !== 'string' || !email || !code) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Email y código válidos son requeridos' });
	}
	try {
		const user = await User.findOne({
			email: String(email),
			verificationCode: String(code),
		});
		if (!user) {
			return res
				.status(Status.BAD_REQUEST)
				.json({ error: 'Código de verificación inválido' });
		}
		user.isVerified = true;
		user.verificationCode = undefined;
		await user.save();
		// Enviar correo de bienvenida
		await sendAuthEmail({
			userEmail: user.email,
			userName: user.username,
			type: 'welcome',
		});
		return res.status(Status.SUCCESS).json({
			message: 'Email verificado exitosamente',
			user: {
				id: user._id,
				username: user.username,
				email: user.email,
				isVerified: user.isVerified,
			},
		});
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};

export const forgotPassword = async (req: Request, res: Response) => {
	const { email } = req.body;
	try {
		const user = await User.findOne({ email });
		if (!user) {
			// Por seguridad, no revelamos si el email existe o no
			return res.status(Status.SUCCESS).json({
				message:
					'Si el email existe, recibirás instrucciones para recuperar tu contraseña',
			});
		}
		const resetToken = generateResetToken();
		const resetTokenExpiry = new Date(Date.now() + 3600000); // 1 hora
		user.resetPasswordToken = resetToken;
		user.resetPasswordExpiry = resetTokenExpiry;
		await user.save();
		// Enviar correo de recuperación
		const emailSent = await sendAuthEmail({
			userEmail: user.email,
			userName: user.username,
			token: resetToken,
			type: 'reset_password',
		});
		return res.status(Status.SUCCESS).json({
			message:
				'Si el email existe, recibirás instrucciones para recuperar tu contraseña',
			emailSent,
		});
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};

export const resetPassword = async (req: Request, res: Response) => {
	const { token, newPassword } = req.body;
	if (
		typeof token !== 'string' ||
		typeof newPassword !== 'string' ||
		!token ||
		newPassword.length < 8
	) {
		return res.status(Status.BAD_REQUEST).json({
			error: 'Token válido y contraseña de al menos 8 caracteres son requeridos',
		});
	}
	try {
		const user = await User.findOne({
			resetPasswordToken: token,
			resetPasswordExpiry: { $gt: Date.now() },
		});
		if (!user) {
			return res
				.status(Status.BAD_REQUEST)
				.json({ error: 'Token de recuperación inválido o expirado' });
		}
		const hashedPassword = await bcrypt.hash(newPassword, 10);
		user.password = hashedPassword;
		user.resetPasswordToken = undefined;
		user.resetPasswordExpiry = undefined;
		await user.save();

		return res.status(Status.SUCCESS).json({
			message: 'Contraseña actualizada exitosamente',
		});
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};

// Endpoint GET para verificar por enlace (para cuando el usuario hace clic en el correo)
export const verifyEmailByLink = async (req: Request, res: Response) => {
	const { email, code } = req.query;

	if (typeof email !== 'string' || typeof code !== 'string' || !email || !code) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Email y código son requeridos' });
	}

	try {
		const user = await User.findOne({
			email: String(email),
			verificationCode: String(code),
		});

		if (!user) {
			return res
				.status(Status.BAD_REQUEST)
				.json({ error: 'Código de verificación inválido' });
		}

		user.isVerified = true;
		user.verificationCode = undefined;
		await user.save();

		// Enviar correo de bienvenida
		await sendAuthEmail({
			userEmail: user.email,
			userName: user.username,
			type: 'welcome',
		});

		// Redirigir al frontend con mensaje de éxito
		return res.redirect(
			`${
				process.env.FRONTEND_URL || 'http://localhost:4200'
			}/login?verified=true`
		);
	} catch (e) {
		return res.redirect(
			`${
				process.env.FRONTEND_URL || 'http://localhost:4200'
			}/login?error=verification_failed`
		);
	}
};

export const resendVerificationCode = async (req: Request, res: Response) => {
	const { email } = req.body;

	try {
		const user = await User.findOne({ email });

		if (!user) {
			return res
				.status(Status.NOT_FOUND)
				.json({ error: 'Usuario no encontrado' });
		}

		if (user.isVerified) {
			return res
				.status(Status.BAD_REQUEST)
				.json({ error: 'El email ya está verificado' });
		}

		// Generar nuevo código
		const verificationCode = generateVerificationCode();
		user.verificationCode = verificationCode;
		await user.save();

		// Enviar correo con nuevo código
		const emailSent = await sendAuthEmail({
			userEmail: user.email,
			userName: user.username,
			code: verificationCode,
			type: 'verification',
		});

		return res.status(Status.SUCCESS).json({
			message: 'Código de verificación reenviado exitosamente',
			emailSent,
		});
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};
