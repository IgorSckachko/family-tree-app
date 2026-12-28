// Пароль на файл копии: ключ из пароля (PBKDF2, SHA-256) и шифр AES-GCM
// из встроенной в браузер библиотеки. Без пароля файл открыть нельзя никому.

const ROUNDS = 600000; // замедляет подбор пароля

// байты ↔ base64 по частям: большие копии не помещаются в один вызов
const toBase64 = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
};
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

async function keyFrom(password, salt, rounds) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// Объект → зашифрованный объект для записи в файл.
async function lock(data, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const secret = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt, ROUNDS), new TextEncoder().encode(JSON.stringify(data)));
  return { locked: 'letopis-1', rounds: ROUNDS, salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(secret)) };
}

const isLocked = t => t?.locked === 'letopis-1';

// Обратно; при неверном пароле или испорченном файле — ошибка.
async function unlock(t, password) {
  const rounds = Math.min(Number(t.rounds) || ROUNDS, 5e6);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(t.iv) }, await keyFrom(password, fromBase64(t.salt), rounds), fromBase64(t.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

if (typeof module !== 'undefined') module.exports = { lock, unlock, isLocked };
