const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/*
 * 账号服务适配层。
 *
 * 当前实现：
 *   LocalAccountService —— 本地账号，用户名 + 密码（scrypt 加盐哈希），账号文件 account.json。
 *
 * 为后续生态/云端预留的接口（RemoteAccountService 应实现同样的方法）：
 *   register({ username, password, remember }) -> { ok, account?, error? }
 *   login({ username, password, remember })    -> { ok, account?, error? }
 *   logout()                                   -> { ok }
 *   getSession()                               -> { authenticated, hasAccount, account?, mode }
 *
 * main.cjs 只通过这组方法访问账号；后续接入服务器时替换 provider 即可，
 * 渲染层的登录界面和 App 登录门禁无需改动。
 */

const USERNAME_RE = /^[\p{L}\p{N}_.·-]{2,24}$/u;
const MIN_PASSWORD_LENGTH = 6;

function publicAccount(account) {
  return account
    ? { id: account.id, username: account.username, createdAt: account.createdAt }
    : undefined;
}

function createLocalAccountService({ filePath }) {
  let memorySession = null; // 仅保留在本次进程内（未勾选“记住登录”时）

  function emptyStore() {
    return { version: 1, account: null, session: null };
  }

  function readStore() {
    try {
      if (!fs.existsSync(filePath)) return emptyStore();
      const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return emptyStore();
      return {
        version: 1,
        account: data.account && typeof data.account === 'object' ? data.account : null,
        session: data.session && typeof data.session === 'object' ? data.session : null,
      };
    } catch (error) {
      console.error('[EquilibraGrow] 读取账号文件失败', error);
      return emptyStore();
    }
  }

  function writeStore(store) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(store, null, 2), 'utf8');
    try {
      fs.renameSync(temp, filePath);
    } catch {
      fs.writeFileSync(filePath, JSON.stringify(store, null, 2), 'utf8');
      try {
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
      } catch {
        /* ignore */
      }
    }
  }

  function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64);
  }

  function verifyPassword(password, account) {
    try {
      const salt = String(account.salt || '');
      const expected = Buffer.from(String(account.passwordHash || ''), 'hex');
      const actual = hashPassword(password, salt);
      return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  function setSession(store, remember) {
    store.session = remember
      ? { remembered: true, loggedInAt: new Date().toISOString() }
      : null;
    writeStore(store);
    memorySession = remember ? null : { accountId: store.account.id };
  }

  function register({ username, password, remember } = {}) {
    try {
      const store = readStore();
      if (store.account) return { ok: false, error: '本机已有本地账号，请直接登录。' };
      const name = String(username ?? '').trim();
      const pass = String(password ?? '');
      if (!USERNAME_RE.test(name)) {
        return { ok: false, error: '用户名需为 2–24 个字符，可使用中文、字母、数字、下划线、点或连字符。' };
      }
      if (pass.length < MIN_PASSWORD_LENGTH) {
        return { ok: false, error: `密码至少需要 ${MIN_PASSWORD_LENGTH} 位。` };
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const account = {
        id: `acct-${crypto.randomBytes(10).toString('hex')}`,
        username: name,
        salt,
        passwordHash: hashPassword(pass, salt).toString('hex'),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      store.account = account;
      store.session = null;
      writeStore(store);
      memorySession = null;
      setSession(store, Boolean(remember));
      return { ok: true, account: publicAccount(account) };
    } catch (error) {
      return { ok: false, error: `创建本地账号失败：${error instanceof Error ? error.message : String(error)}` };
    }
  }

  function login({ username, password, remember } = {}) {
    try {
      const store = readStore();
      if (!store.account) return { ok: false, error: '本机还没有账号，请先创建本地账号。' };
      const name = String(username ?? '').trim().toLowerCase();
      const pass = String(password ?? '');
      if (!name || !pass) return { ok: false, error: '请输入用户名和密码。' };
      if (store.account.username.toLowerCase() !== name || !verifyPassword(pass, store.account)) {
        return { ok: false, error: '用户名或密码不正确。' };
      }
      setSession(store, Boolean(remember));
      return { ok: true, account: publicAccount(store.account) };
    } catch (error) {
      return { ok: false, error: `登录失败：${error instanceof Error ? error.message : String(error)}` };
    }
  }

  function logout() {
    try {
      const store = readStore();
      store.session = null;
      writeStore(store);
      memorySession = null;
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  function getSession() {
    const store = readStore();
    const hasAccount = Boolean(store.account);
    if (!hasAccount) {
      memorySession = null;
      return { authenticated: false, hasAccount: false, mode: 'local' };
    }
    const remembered = Boolean(store.session && store.session.remembered);
    const inMemory = Boolean(memorySession && memorySession.accountId === store.account.id);
    return {
      authenticated: remembered || inMemory,
      hasAccount,
      account: remembered || inMemory ? publicAccount(store.account) : undefined,
      mode: 'local',
    };
  }

  return { register, login, logout, getSession, provider: 'local' };
}

function createAccountService(options) {
  // 后续接入服务器时，可在这里按 provider 选择 RemoteAccountService（同一接口）。
  return createLocalAccountService(options);
}

module.exports = { createAccountService, createLocalAccountService };
