'use client';
import React, { useState, useEffect } from 'react';
import { supabase } from '../supabaseClient';
import { Mail, Lock, User, Cpu, Eye, EyeOff, Check, X, ShieldAlert, Sparkles, Sun, Moon, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { BRAND } from '../utils/brand';
import { validateEmail, ALLOWED_EMAIL_DOMAINS } from '../utils/emailPolicy';

export default function Auth({ onAuthSuccess, isDemoMode, initialView = 'login' }) {
  const [isLogin, setIsLogin] = useState(initialView === 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState({ text: '', type: '' });
  const [theme, setTheme] = useState('dark');

  useEffect(() => {
    const saved = localStorage.getItem('ide_theme') || 'dark';
    setTheme(saved);
    document.documentElement.setAttribute('data-theme', saved);
    if (new URLSearchParams(window.location.search).get('error') === 'domain') {
      setMessage({ text: 'That account is not allowed. Please sign in with a Gmail address.', type: 'error' });
    }
  }, []);

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('ide_theme', next);
    document.documentElement.setAttribute('data-theme', next);
  };

  // Signup password strength checks
  const [passwordChecks, setPasswordChecks] = useState({
    length: false,
    number: false,
    special: false
  });

  useEffect(() => {
    if (!isLogin) {
      setPasswordChecks({
        length: password.length >= 6,
        number: /\d/.test(password),
        special: /[^A-Za-z0-9]/.test(password)
      });
    }
  }, [password, isLogin]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage({ text: '', type: '' });

    if (!email || !password) {
      setMessage({ text: 'Please fill in all fields.', type: 'error' });
      setLoading(false);
      return;
    }

    const emailProblem = validateEmail(email);
    if (emailProblem) {
      setMessage({ text: emailProblem, type: 'error' });
      setLoading(false);
      return;
    }

    if (!isLogin && !displayName) {
      setMessage({ text: 'Please enter a display name.', type: 'error' });
      setLoading(false);
      return;
    }

    if (!isLogin && (!passwordChecks.length || !passwordChecks.number || !passwordChecks.special)) {
      setMessage({ text: 'Please meet all password strength requirements.', type: 'error' });
      setLoading(false);
      return;
    }

    try {
      if (isLogin) {
        // Log in
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password
        });

        if (error) throw error;

        setMessage({ text: 'Login successful! Redirecting...', type: 'success' });
        setTimeout(() => {
          onAuthSuccess(data.user);
        }, 1000);
      } else {
        // Sign up
        const { error } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: { data: { display_name: displayName } }
        });

        if (error) throw error;

        // Auto-login immediately after signup (email confirmation is disabled)
        const { data: loginData, error: loginError } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        if (loginError) {
          // Fallback: show success and let user log in manually
          setMessage({ text: 'Account created! Please log in with your credentials.', type: 'success' });
          setIsLogin(true);
          setPassword('');
        } else {
          setMessage({ text: 'Registration successful! Welcome to Multi Agent Based Coding Assistant in IDE.', type: 'success' });
          setTimeout(() => onAuthSuccess(loginData.user), 800);
        }
      }
    } catch (error) {
      // One generic message for a wrong e-mail or password, so the form never reveals which of the two was wrong
      const wrongCredentials = /invalid login credentials/i.test(error?.message || '');
      setMessage({ text: wrongCredentials ? 'Invalid email or password.' : (error.message || 'An error occurred during authentication.'), type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.container}>
      {/* Background ambient glows */}
      <div style={styles.glow1}></div>
      <div style={styles.glow2}></div>

      <div className="glass-card animate-fade-in" style={styles.card}>
        {/* Top utility row: Back to home & Theme Toggle */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <Link href="/" style={{
            display: 'flex', alignItems: 'center', gap: '6px',
            color: 'var(--text-secondary)', textDecoration: 'none',
            fontSize: '0.82rem', fontWeight: 500, transition: 'color 0.2s ease'
          }}>
            <ArrowLeft size={15} /> Back to Home
          </Link>
          <button
            onClick={handleToggleTheme}
            style={{
              background: 'var(--bg-tertiary)',
              border: '1px solid var(--border-color)',
              borderRadius: '8px',
              width: '34px',
              height: '34px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark'
              ? <Sun size={16} color="var(--warning)" />
              : <Moon size={16} color="var(--color-primary)" />}
          </button>
        </div>

        <div style={styles.header}>
          <div style={styles.logoContainer}>
            <Cpu size={32} style={styles.logoIcon} />
            <div style={styles.logoOverlay}></div>
          </div>
          <h1 style={{ ...styles.title, textAlign: 'center', fontSize: '1.5rem', lineHeight: 1.3 }}>{BRAND.name}</h1>
          <p style={styles.subtitle}>{BRAND.tagline}</p>
          {isDemoMode && (
            <div style={styles.demoBadge}>
              <Sparkles size={12} />
              <span>Offline Demo Mode Active</span>
            </div>
          )}
        </div>

        {/* Tab Selection */}
        <div style={styles.tabContainer}>
          <button
            onClick={() => { setIsLogin(true); setMessage({ text: '', type: '' }); }}
            style={{
              ...styles.tabButton,
              backgroundColor: isLogin ? 'var(--color-primary)' : 'transparent',
              color: isLogin ? '#ffffff' : 'var(--text-secondary)',
              borderRadius: '8px',
              boxShadow: isLogin ? '0 2px 10px var(--color-primary-glow)' : 'none',
              border: 'none',
            }}
          >
            Log In
          </button>
          <button
            onClick={() => { setIsLogin(false); setMessage({ text: '', type: '' }); }}
            style={{
              ...styles.tabButton,
              backgroundColor: !isLogin ? 'var(--color-primary)' : 'transparent',
              color: !isLogin ? '#ffffff' : 'var(--text-secondary)',
              borderRadius: '8px',
              boxShadow: !isLogin ? '0 2px 10px var(--color-primary-glow)' : 'none',
              border: 'none',
            }}
          >
            Create Account
          </button>
        </div>

        {message.text && (
          <div style={{
            ...styles.alert,
            backgroundColor: message.type === 'success' ? 'var(--success-glow)' : 'var(--error-glow)',
            borderColor: message.type === 'success' ? 'var(--success)' : 'var(--error)',
            color: message.type === 'success' ? 'var(--success)' : 'var(--error)'
          }}>
            {message.type === 'success' ? <Check size={16} /> : <ShieldAlert size={16} />}
            <span style={styles.alertText}>{message.text}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={styles.form}>
          {!isLogin && (
            <div style={styles.inputGroup}>
              <label style={styles.label}>Display Name</label>
              <div style={styles.inputWrapper}>
                <User size={18} style={styles.inputIcon} />
                <input
                  type="text"
                  placeholder="e.g. John Doe"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="form-input"
                  style={styles.field}
                />
              </div>
            </div>
          )}

          <div style={styles.inputGroup}>
            <label style={styles.label}>Gmail address</label>
            <div style={styles.inputWrapper}>
              <Mail size={18} style={styles.inputIcon} />
              <input
                type="email"
                placeholder="you@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="form-input"
                style={styles.field}
                autoComplete="email"
                aria-describedby="email-policy"
              />
            </div>
            <span id="email-policy" className="ui-help" style={{ marginTop: 6, display: 'block' }}>
              Only {ALLOWED_EMAIL_DOMAINS.map(d => `@${d}`).join(' / ')} accounts can sign in.
            </span>
          </div>

          <div style={styles.inputGroup}>
            <label style={styles.label}>Password</label>
            <div style={styles.inputWrapper}>
              <Lock size={18} style={styles.inputIcon} />
              <input
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="form-input"
                style={{ ...styles.field, paddingRight: '44px' }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={styles.eyeButton}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {/* Password strength checklist */}
          {!isLogin && (
            <div style={styles.strengthContainer}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={styles.strengthTitle}>Password requirements:</span>
                <span style={{ fontSize: '0.72rem', color: (passwordChecks.length && passwordChecks.number && passwordChecks.special) ? 'var(--success)' : 'var(--text-muted)', fontWeight: 600 }}>
                  {[passwordChecks.length, passwordChecks.number, passwordChecks.special].filter(Boolean).length}/3 Met
                </span>
              </div>
              <div style={styles.strengthGrid}>
                <div style={{
                  ...styles.checkItem,
                  color: passwordChecks.length ? 'var(--success)' : 'var(--text-secondary)'
                }}>
                  <div style={{
                    width: '18px', height: '18px', borderRadius: '50%',
                    backgroundColor: passwordChecks.length ? 'var(--success-glow)' : 'var(--error-glow)',
                    border: `1px solid ${passwordChecks.length ? 'var(--success)' : 'var(--error)'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                  }}>
                    {passwordChecks.length ? <Check size={11} color="var(--success)" /> : <X size={11} color="var(--error)" />}
                  </div>
                  <span style={{
                    ...styles.checkText,
                    color: passwordChecks.length ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontWeight: passwordChecks.length ? 600 : 400
                  }}>At least 6 characters</span>
                </div>

                <div style={{
                  ...styles.checkItem,
                  color: passwordChecks.number ? 'var(--success)' : 'var(--text-secondary)'
                }}>
                  <div style={{
                    width: '18px', height: '18px', borderRadius: '50%',
                    backgroundColor: passwordChecks.number ? 'var(--success-glow)' : 'var(--error-glow)',
                    border: `1px solid ${passwordChecks.number ? 'var(--success)' : 'var(--error)'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                  }}>
                    {passwordChecks.number ? <Check size={11} color="var(--success)" /> : <X size={11} color="var(--error)" />}
                  </div>
                  <span style={{
                    ...styles.checkText,
                    color: passwordChecks.number ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontWeight: passwordChecks.number ? 600 : 400
                  }}>Contains a number (0-9)</span>
                </div>

                <div style={{
                  ...styles.checkItem,
                  color: passwordChecks.special ? 'var(--success)' : 'var(--text-secondary)'
                }}>
                  <div style={{
                    width: '18px', height: '18px', borderRadius: '50%',
                    backgroundColor: passwordChecks.special ? 'var(--success-glow)' : 'var(--error-glow)',
                    border: `1px solid ${passwordChecks.special ? 'var(--success)' : 'var(--error)'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                  }}>
                    {passwordChecks.special ? <Check size={11} color="var(--success)" /> : <X size={11} color="var(--error)" />}
                  </div>
                  <span style={{
                    ...styles.checkText,
                    color: passwordChecks.special ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontWeight: passwordChecks.special ? 600 : 400
                  }}>Contains special character (!@#$%...)</span>
                </div>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-primary"
            style={styles.submitBtn}
          >
            {loading ? (
              <div style={styles.spinner}></div>
            ) : (
              <>
                <span>{isLogin ? 'Sign In to Workspace' : 'Initialize Developer Account'}</span>
                <Sparkles size={16} />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

const styles = {
  container: {
    position: 'relative',
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '20px',
    backgroundColor: 'var(--bg-primary)',
    overflow: 'hidden',
  },
  glow1: {
    position: 'absolute',
    width: '400px',
    height: '400px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, var(--color-primary-glow) 0%, transparent 70%)',
    top: '15%',
    left: '15%',
    pointerEvents: 'none',
  },
  glow2: {
    position: 'absolute',
    width: '500px',
    height: '500px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(168, 85, 247, 0.1) 0%, transparent 70%)',
    bottom: '10%',
    right: '15%',
    pointerEvents: 'none',
  },
  card: {
    width: '100%',
    maxWidth: '460px',
    padding: '40px 32px',
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
    zIndex: 1,
  },
  header: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    marginBottom: '28px',
  },
  logoContainer: {
    position: 'relative',
    width: '64px',
    height: '64px',
    borderRadius: '16px',
    background: 'linear-gradient(135deg, var(--color-primary), var(--color-secondary))',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: '16px',
    boxShadow: '0 8px 20px rgba(124, 58, 237, 0.4)',
  },
  logoIcon: {
    color: '#ffffff',
    zIndex: 2,
    animation: 'pulseGlow 2s infinite',
  },
  logoOverlay: {
    position: 'absolute',
    top: '2px',
    left: '2px',
    right: '2px',
    bottom: '2px',
    background: 'var(--bg-secondary)',
    borderRadius: '14px',
    zIndex: 1,
  },
  title: {
    fontSize: '1.8rem',
    fontWeight: '700',
    color: 'var(--text-primary)',
    letterSpacing: '-0.02em',
    marginBottom: '4px',
  },
  subtitle: {
    fontSize: '0.9rem',
    color: 'var(--text-secondary)',
    textAlign: 'center',
  },
  demoBadge: {
    marginTop: '12px',
    padding: '4px 10px',
    borderRadius: '20px',
    backgroundColor: 'var(--success-glow)',
    border: '1px solid var(--success)',
    color: 'var(--success)',
    fontSize: '0.75rem',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontWeight: '600',
  },
  tabContainer: {
    display: 'flex',
    width: '100%',
    marginBottom: '24px',
    backgroundColor: 'var(--bg-tertiary)',
    padding: '4px',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
    gap: '4px',
  },
  tabButton: {
    flex: 1,
    padding: '10px',
    background: 'none',
    border: 'none',
    fontFamily: 'inherit',
    fontSize: '0.88rem',
    fontWeight: '600',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
  alert: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '12px 16px',
    borderRadius: '8px',
    border: '1px solid',
    marginBottom: '20px',
    fontSize: '0.85rem',
    animation: 'fadeIn 0.2s ease-out',
  },
  alertText: {
    flex: 1,
    lineHeight: 1.4,
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '18px',
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  label: {
    fontSize: '0.85rem',
    fontWeight: '500',
    color: 'var(--text-secondary)',
  },
  inputWrapper: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    width: '100%',
  },
  inputIcon: {
    position: 'absolute',
    left: '14px',
    color: 'var(--text-muted)',
    pointerEvents: 'none',
    zIndex: 2,
  },
  field: {
    width: '100%',
    padding: '12px 14px 12px 42px',
    height: '46px',
    boxSizing: 'border-box',
    borderRadius: '10px',
  },
  eyeButton: {
    position: 'absolute',
    right: '12px',
    background: 'none',
    border: 'none',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px',
    borderRadius: '6px',
    zIndex: 2,
    transition: 'color 0.15s ease',
  },
  strengthContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    padding: '14px 16px',
    borderRadius: '12px',
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
  },
  strengthTitle: {
    fontSize: '0.8rem',
    fontWeight: '700',
    color: 'var(--text-primary)',
    letterSpacing: '0.01em',
  },
  strengthGrid: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  checkItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '0.8rem',
  },
  checkText: {
    fontSize: '0.8rem',
    fontWeight: '500',
  },
  submitBtn: {
    marginTop: '8px',
    padding: '14px',
    fontSize: '0.95rem',
    fontWeight: '700',
  },
  spinner: {
    width: '20px',
    height: '20px',
    border: '2px solid rgba(255,255,255,0.3)',
    borderTopColor: '#ffffff',
    borderRadius: '50%',
    animation: 'rotate3d 0.8s linear infinite',
  }
};
