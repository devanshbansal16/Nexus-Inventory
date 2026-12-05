const crypto = require('crypto');

const PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';

function getEncryptionKey() {
  const rawKey =
    process.env.CREDENTIALS_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'nexus_cims_dev_credentials_fallback_key';

  return crypto.createHash('sha256').update(String(rawKey)).digest();
}

/**
 * Encrypts sensitive marketplace credentials (refresh tokens, API secrets) using AES-256-GCM.
 */
function encryptSecret(plainText) {
  if (plainText === undefined || plainText === null || plainText === '') {
    return '';
  }

  const str = String(plainText);
  if (str.startsWith(PREFIX)) {
    return str;
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts credentials encrypted by encryptSecret(). Passes through legacy plaintext strings.
 */
function decryptSecret(value) {
  if (!value) return '';
  const str = String(value);
  if (!str.startsWith(PREFIX)) {
    return str;
  }

  const payload = str.slice(PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted credential payload');
  }

  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    getEncryptionKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

/**
 * Produces a safe masked display preview without exposing the secret value.
 */
function maskSecret(value) {
  if (!value) return '';
  let plain = '';
  try {
    plain = decryptSecret(value);
  } catch {
    return '••••••••';
  }
  if (!plain) return '';
  if (plain.length <= 4) return '••••';
  return `••••${plain.slice(-4)}`;
}

module.exports = {
  encryptSecret,
  decryptSecret,
  maskSecret,
};
