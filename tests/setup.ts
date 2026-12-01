// Mock environment variables
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.MONGODB_URI = 'mongodb://localhost:27017/orbit-test';
process.env.SMTP_HOST = 'smtp.gmail.com';
process.env.SMTP_PORT = '587';
process.env.SMTP_USER = 'test@example.com';
process.env.SMTP_PASS = 'test-password';
process.env.FROM_EMAIL = 'test@example.com';
process.env.FRONTEND_URL = 'http://localhost:3001';

// Mock nodemailer
jest.mock('nodemailer', () => ({
  createTransport: jest.fn().mockReturnValue({
    sendMail: jest.fn().mockResolvedValue({ messageId: 'test-message-id' })
  })
}));

// Mock bcrypt
jest.mock('bcrypt', () => ({
  compare: jest.fn().mockResolvedValue(true),
  hash: jest.fn().mockResolvedValue('$2b$10$hashedpassword'),
  genSalt: jest.fn().mockResolvedValue('$2b$10$saltsalt')
}));

// Mock file upload paths
jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs');
  return {
    ...actualFs,
    existsSync: jest.fn().mockReturnValue(true),
    mkdirSync: jest.fn()
  };
});

// Mock mongoose connection for tests that don't need real DB
jest.mock('mongoose', () => {
  const types = {
    String: String,
    ObjectId: String,
    Boolean: Boolean,
    Number: Number,
    Date: Date,
  };
  return {
    connect: jest.fn().mockResolvedValue({}),
    connection: {
      dropDatabase: jest.fn().mockResolvedValue({}),
      close: jest.fn().mockResolvedValue({}),
      collections: {}
    },
    model: jest.fn(),
    Schema: Object.assign(jest.fn().mockImplementation(() => ({})), {
      Types: types
    }),
    SchemaTypes: types,
    Types: {
      ObjectId: jest.fn((val?: string) => ({
        toString: () => (typeof val === 'string' ? val : '507f1f77bcf86cd799439011'),
      })),
    },
    isValidObjectId: jest.fn(
      (val: unknown) => typeof val === 'string' && /^[a-fA-F0-9]{24}$/.test(val)
    ),
  };
});