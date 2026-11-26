export const MIN_NEW_PASSWORD_CHARACTERS = 12;
export const MAX_PASSWORD_BYTES = 72;

/** @param {string} value */
export function passwordByteLength(value) {
  return new TextEncoder().encode(value).byteLength;
}

/** @param {string} value */
export function isNewPasswordValid(value) {
  return [...value].length >= MIN_NEW_PASSWORD_CHARACTERS && passwordByteLength(value) <= MAX_PASSWORD_BYTES;
}

export const newPasswordHint = "Usa al menos 12 caracteres y un máximo de 72 bytes UTF-8.";
