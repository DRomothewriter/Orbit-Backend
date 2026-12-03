import { Router } from 'express';
import { login, signup, verifyEmail, verifyEmailByLink, forgotPassword, resetPassword, resendVerificationCode, google } from './auth.controller';
import { loginLimiter, signupLimiter, forgotPasswordLimiter, resetPasswordLimiter } from '../middlewares/rateLimiters';

const router = Router();

/**
 * @swagger
 * /auth/login:
 *   post:
 *     description: Iniciar sesión de usuario
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *               password:
 *                 type: string
 *     responses:
 *       200:
 *         description: Sesión iniciada correctamente
 *       401:
 *         description: Credenciales inválidas
 *       429:
 *         description: Demasiados intentos de inicio de sesión
 */
router.post('/login', loginLimiter, login);

/**
 * @swagger
 * /auth/signup:
 *   post:
 *     description: Registrar un nuevo usuario
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               password:
 *                 type: string
 *     responses:
 *       201:
 *         description: Usuario registrado correctamente
 *       409:
 *         description: El usuario ya existe
 *       429:
 *         description: Demasiados intentos de registro
 */
router.post('/signup', signupLimiter, signup);

router.post('/google', google);

/**
 * @swagger
 * /auth/verify:
 *   get:
 *     description: Verificar email por enlace (desde correo)
 *     security: []
 *     parameters:
 *       - in: query
 *         name: email
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: code
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       302:
 *         description: Redirección al frontend
 */
router.get('/verify', verifyEmailByLink);

/**
 * @swagger
 * /auth/verify-email:
 *   post:
 *     description: Verificar email con código de verificación
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               code:
 *                 type: string
 *     responses:
 *       200:
 *         description: Email verificado exitosamente
 *       400:
 *         description: Código inválido
 */
router.post('/verify-email', verifyEmail);

/**
 * @swagger
 * /auth/resend-verification:
 *   post:
 *     description: Reenviar código de verificación
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: Código reenviado exitosamente
 *       404:
 *         description: Usuario no encontrado
 */
router.post('/resend-verification', resendVerificationCode);

/**
 * @swagger
 * /auth/forgot-password:
 *   post:
 *     description: Solicitar recuperación de contraseña
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: Instrucciones enviadas por correo
 *       429:
 *         description: Demasiadas solicitudes de recuperación de contraseña
 */
router.post('/forgot-password', forgotPasswordLimiter, forgotPassword);

/**
 * @swagger
 * /auth/reset-password:
 *   post:
 *     description: Restablecer contraseña con token
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               token:
 *                 type: string
 *               newPassword:
 *                 type: string
 *                 minLength: 6
 *     responses:
 *       200:
 *         description: Contraseña actualizada exitosamente
 *       400:
 *         description: Token inválido o expirado
 *       429:
 *         description: Demasiados intentos de restablecimiento de contraseña
 */
router.post('/reset-password', resetPasswordLimiter, resetPassword);

export default router;
