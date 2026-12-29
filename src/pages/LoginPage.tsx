import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useAuthStore } from '../auth';
import '../styles/auth.css';

/**
 * 本地账号登录 / 首次创建账号。
 * 目前不连接服务器；界面与 account service 已按可替换服务端适配层设计。
 */
export function LoginPage() {
  const hasAccount = useAuthStore((s) => s.hasAccount);
  const busy = useAuthStore((s) => s.busy);
  const error = useAuthStore((s) => s.error);
  const register = useAuthStore((s) => s.register);
  const login = useAuthStore((s) => s.login);
  const clearError = useAuthStore((s) => s.clearError);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const isRegister = !hasAccount;
  const shownError = localError || (error && !busy ? error : null);

  useEffect(() => {
    clearError();
  }, [clearError]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    clearError();
    const name = username.trim();
    if (!name) {
      setLocalError('请输入用户名。');
      return;
    }
    if (!password) {
      setLocalError('请输入密码。');
      return;
    }
    if (isRegister) {
      if (password.length < 6) {
        setLocalError('密码至少需要 6 位。');
        return;
      }
      if (password !== confirm) {
        setLocalError('两次输入的密码不一致。');
        return;
      }
      await register({ username: name, password, remember });
    } else {
      await login({ username: name, password, remember });
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-atmosphere" aria-hidden="true" />
      <div className="auth-shell">
        <section className="auth-intro" aria-label="产品介绍">
          <div className="auth-brand">
            <span className="auth-brand-mark">
              <BrandMark size={34} />
            </span>
            <div>
              <div className="auth-brand-name serif">图式生长</div>
              <div className="auth-brand-en">EQUILIBRAGROW</div>
            </div>
          </div>
          <div className="auth-intro-main">
            <div className="auth-eyebrow mono">A PLACE TO GROW YOUR MIND</div>
            <h1 className="auth-headline serif">
              从一个问题开始，
              <br />
              让理解沿着脉络生长。
            </h1>
            <p className="auth-lead">
              把不懂的地方问出来，把回答里的要点留下来，再用复习把它们握稳。
              你的知识库只保存在这台电脑上。
            </p>
          </div>
          <div className="auth-intro-foot">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>本地优先 · 默认离线可用 · AI 仅在你主动配置后联网</span>
          </div>
        </section>

        <section className="auth-card" aria-label={isRegister ? '创建本地账号' : '登录'}>
          <div className="auth-card-kicker mono">{isRegister ? 'FIRST TIME HERE' : 'WELCOME BACK'}</div>
          <h2 className="auth-card-title serif">{isRegister ? '创建你的本地账号' : '登录图式生长'}</h2>
          <p className="auth-card-sub">
            {isRegister
              ? '这是这台电脑上的第一个账号。创建后即可进入你的个人知识库。'
              : '输入用户名和密码，继续你的学习脉络。'}
          </p>

          <form className="auth-form" onSubmit={(event) => void submit(event)} noValidate>
            <div className="field">
              <label className="field-label" htmlFor="auth-username">
                用户名
              </label>
              <div className="auth-input-wrap">
                <UserRound size={16} aria-hidden="true" />
                <input
                  id="auth-username"
                  className="input auth-input"
                  type="text"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder={isRegister ? '例如：小林' : '你的用户名'}
                  autoComplete="username"
                  maxLength={24}
                  autoFocus
                  disabled={busy}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="auth-password">
                密码
              </label>
              <div className="auth-input-wrap">
                <LockKeyhole size={16} aria-hidden="true" />
                <input
                  id="auth-password"
                  className="input auth-input"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={isRegister ? '至少 6 位' : '输入密码'}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  disabled={busy}
                />
                <button
                  type="button"
                  className="auth-eye"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  title={showPassword ? '隐藏密码' : '显示密码'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {isRegister && (
              <div className="field">
                <label className="field-label" htmlFor="auth-confirm">
                  确认密码
                </label>
                <div className="auth-input-wrap">
                  <LockKeyhole size={16} aria-hidden="true" />
                  <input
                    id="auth-confirm"
                    className="input auth-input"
                    type={showPassword ? 'text' : 'password'}
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    placeholder="再输入一次"
                    autoComplete="new-password"
                    disabled={busy}
                  />
                </div>
              </div>
            )}

            <label className="checkbox-row auth-remember">
              <input
                id="auth-remember"
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
                disabled={busy}
              />
              <span>记住登录状态（在这台电脑上自动登录）</span>
            </label>

            {shownError && (
              <div className="auth-error" role="alert">
                {shownError}
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-lg auth-submit" disabled={busy}>
              {busy ? <span className="spinner" /> : <ArrowRight size={17} />}
              {busy ? '正在进入…' : isRegister ? '创建并进入' : '登录'}
            </button>
          </form>

          <div className="auth-card-foot">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>
              {isRegister
                ? '密码以加盐哈希保存，不写入明文。当前仅支持本机账号，后续可切换为服务端账号。'
                : '本地账号没有找回密码功能，请妥善保管密码。后续接入云端账号时无需改界面。'}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}

export default LoginPage;
