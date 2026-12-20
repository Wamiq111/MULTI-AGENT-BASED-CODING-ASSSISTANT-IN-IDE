'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Cpu, Terminal, Sparkles, Layers, ShieldCheck, ArrowRight, GitMerge, Zap, Database, Code2, Sun, Moon } from 'lucide-react';
import { isSupabaseConfigured, supabase, getUserProfile } from '../supabaseClient';
import { useRouter } from 'next/navigation';
import { BRAND } from '../utils/brand';

const FEATURES = [
  {
    icon: Terminal,
    color: 'var(--color-primary)',
    title: 'Monaco-Powered Editor',
    desc: 'VS Code-grade editing experience with syntax highlighting, IntelliSense, multi-tab support, and a full virtual filesystem.'
  },
  {
    icon: GitMerge,
    color: 'var(--color-secondary)',
    title: 'Multi-Agent Orchestration',
    desc: 'A master Orchestrator routes your tasks to specialized Coding, Review, Debug, Testing, and Architect agents automatically.'
  },
  {
    icon: Database,
    color: 'var(--color-accent)',
    title: 'Cloud Persistence',
    desc: 'All your projects, files, and chat history are stored securely in Supabase — fully synced across devices and sessions.'
  },
  {
    icon: ShieldCheck,
    color: '#10b981',
    title: 'Secure by Design',
    desc: 'Row-level security, encrypted sessions, and admin-level oversight. Bring your own API keys for complete privacy.'
  },
  {
    icon: Zap,
    color: '#f59e0b',
    title: 'Multi-Model AI',
    desc: 'Switch between Groq, OpenAI ChatGPT, Claude, Gemini, and DeepSeek — pick the frontier AI that best suits your task.'
  },
  {
    icon: Code2,
    color: '#f43f5e',
    title: 'Supervisor Oversight',
    desc: 'Supervisor dashboard allows administrators to inspect user accounts, project repositories, and AI interaction histories in real-time.'
  }
];

const STATS = [
  { number: '5', label: 'Frontier AI Models' },
  { number: '6', label: 'Agent Roles' },
  { number: '∞', label: 'Projects' },
  { number: '100%', label: 'Cloud Synced' },
];

export default function LandingPage() {
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [theme, setTheme] = useState('dark');

  useEffect(() => {
    const saved = localStorage.getItem('ide_theme') || 'dark';
    setTheme(saved);
    document.documentElement.setAttribute('data-theme', saved);

    const configured = isSupabaseConfigured();
    if (configured) {
      supabase.auth.getSession().then(async ({ data: { session } }) => {
        if (session?.user) {
          const { data: prof } = await getUserProfile(session.user.id);
          if (prof?.role === 'admin') {
            router.replace('/admin');
          } else {
            router.replace('/ide');
          }
        }
      });
    }
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, [router]);

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('ide_theme', next);
    document.documentElement.setAttribute('data-theme', next);
  };

  return (
    <div className="landing-container">
      {/* Ambient glows */}
      <div className="bg-glow top-glow" />
      <div className="bg-glow bottom-glow" />
      <div className="bg-glow mid-glow" />
      <div className="grid-overlay" />

      {/* ── Navbar ── */}
      <nav className="landing-nav" style={{ boxShadow: scrolled ? '0 4px 24px rgba(0,0,0,0.3)' : 'none' }}>
        <div className="nav-logo">
          <div className="logo-icon-wrapper">
            <Cpu size={22} color="#ffffff" />
          </div>
          <span className="nav-title">{BRAND.name}</span>
        </div>

        <div className="nav-pill">
          <a href="#features" className="nav-pill-link">Features</a>
          <a href="#stats" className="nav-pill-link">Why Us</a>
          <Link href="/login" className="nav-pill-link">Sign In</Link>
        </div>

        <div className="nav-actions">
          <button
            onClick={handleToggleTheme}
            style={{
              background: 'var(--bg-tertiary)',
              border: '1px solid var(--border-color)',
              borderRadius: '8px',
              width: '36px',
              height: '36px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark'
              ? <Sun size={17} color="var(--warning)" />
              : <Moon size={17} color="var(--color-primary)" />}
          </button>
          <Link href="/login" className="nav-link">Log In</Link>
          <Link href="/signup" className="btn-primary" style={{ padding: '9px 20px', fontSize: '0.88rem' }}>
            Get Started <ArrowRight size={15} />
          </Link>
        </div>
      </nav>

      {/* ── Main ── */}
      <main className="landing-main">
        {/* Hero */}
        <section className="hero-section">
          <div className="badge-pill animate-fade-in" style={{ animationDelay: '0.1s' }}>
            <Sparkles size={14} />
            <span>Multi-Agent AI Coding Assistant Platform</span>
          </div>

          <h1 className="hero-title animate-fade-in" style={{ animationDelay: '0.2s' }}>
            Code Smarter.<br />
            <span className="text-gradient">Build Faster.</span>
          </h1>

          <p className="hero-subtitle animate-fade-in" style={{ animationDelay: '0.3s' }}>
            A next-generation AI-powered IDE with a multi-agent orchestration system. Specialized agents collaborate to write, review, debug, and architect your code — with full cloud persistence and supervisor oversight.
          </p>

          <div className="hero-cta-group animate-fade-in" style={{ animationDelay: '0.4s' }}>
            <Link href="/signup" className="btn-primary hero-btn">
              Start Coding Free <ArrowRight size={18} />
            </Link>
            <Link href="/login" className="btn-secondary hero-btn">
              Sign In
            </Link>
          </div>

          {/* ── Interactive IDE Showcase Window ── */}
          <div className="ide-preview-wrapper animate-fade-in" style={{ animationDelay: '0.45s', marginTop: '48px', width: '100%', maxWidth: '1080px' }}>
            <div style={{
              borderRadius: '16px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-secondary)',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.7), 0 0 40px var(--color-primary-glow)',
              overflow: 'hidden',
              textAlign: 'left'
            }}>
              {/* Window Title Bar */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px',
                borderBottom: '1px solid var(--border-color)',
                background: 'rgba(255, 255, 255, 0.02)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: 11, height: 11, borderRadius: '50%', background: '#ef4444' }} />
                  <div style={{ width: 11, height: 11, borderRadius: '50%', background: '#eab308' }} />
                  <div style={{ width: 11, height: 11, borderRadius: '50%', background: '#22c55e' }} />
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Code2 size={14} color="var(--color-primary-light)" /> {BRAND.name}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '0.72rem', background: 'var(--color-primary-glow)', color: 'var(--color-primary-light)', padding: '3px 10px', borderRadius: '12px', border: '1px solid var(--border-glow)' }}>
                    ● 6 Specialized Agents Active
                  </span>
                </div>
              </div>

              {/* IDE Interior Mockup */}
              <div style={{ display: 'grid', gridTemplateColumns: '46px 200px 1fr 280px', minHeight: '340px', fontSize: '0.85rem' }}>
                {/* Left Mini Activity Bar */}
                <div style={{ borderRight: '1px solid var(--border-color)', background: 'var(--bg-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '14px 0', gap: '16px' }}>
                  <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'var(--color-primary-glow)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary-light)' }}>
                    <Cpu size={16} />
                  </div>
                  <Terminal size={17} color="var(--text-muted)" />
                  <GitMerge size={17} color="var(--text-muted)" />
                  <Database size={17} color="var(--text-muted)" />
                </div>

                {/* Mini Explorer */}
                <div style={{ borderRight: '1px solid var(--border-color)', background: 'rgba(0,0,0,0.15)', padding: '14px' }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: '10px' }}>
                    Explorer: Project
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.8rem' }}>
                    <div style={{ color: 'var(--text-secondary)', padding: '4px 6px', borderRadius: '4px' }}>📁 src/components</div>
                    <div style={{ color: 'var(--text-primary)', padding: '4px 8px', background: 'var(--bg-hover)', borderRadius: '4px', fontWeight: '600' }}>⚛ AgentPanel.jsx</div>
                    <div style={{ color: 'var(--text-secondary)', padding: '4px 6px', borderRadius: '4px' }}>⚛ EditorPanel.jsx</div>
                    <div style={{ color: 'var(--text-secondary)', padding: '4px 6px', borderRadius: '4px' }}>📄 supabaseClient.js</div>
                  </div>
                </div>

                {/* Mini Code Area */}
                <div style={{ background: 'var(--bg-primary)', padding: '16px', display: 'flex', flexDirection: 'column', fontFamily: 'monospace' }}>
                  <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '0.78rem', background: 'var(--bg-secondary)', padding: '4px 10px', borderRadius: '4px 4px 0 0', border: '1px solid var(--border-color)', borderBottom: 'none', color: 'var(--text-primary)' }}>
                      AgentPanel.jsx
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', lineHeight: '1.7', color: 'var(--text-secondary)' }}>
                    <div><span style={{ color: '#ec4899' }}>const</span> <span style={{ color: '#60a5fa' }}>orchestrateAgent</span> = <span style={{ color: '#f59e0b' }}>async</span> (task) =&gt; &#123;</div>
                    <div style={{ paddingLeft: '16px' }}>
                      <span style={{ color: '#94a3b8' }}>// Master agent routes to specialized agent</span>
                    </div>
                    <div style={{ paddingLeft: '16px' }}>
                      <span style={{ color: '#ec4899' }}>const</span> route = <span style={{ color: '#f59e0b' }}>await</span> aiRouter.<span style={{ color: '#38bdf8' }}>classify</span>(task);
                    </div>
                    <div style={{ paddingLeft: '16px' }}>
                      <span style={{ color: '#10b981' }}>return</span> route.agent.<span style={{ color: '#38bdf8' }}>execute</span>(&#123; context, workspace &#125;);
                    </div>
                    <div>&#125;;</div>
                  </div>
                </div>

                {/* Mini AI Assistant Panel */}
                <div style={{ borderLeft: '1px solid var(--border-color)', background: 'var(--bg-secondary)', padding: '14px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                      <div style={{ width: 24, height: 24, borderRadius: '6px', background: 'linear-gradient(135deg, #7c3aed, #ec4899)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Sparkles size={12} color="#fff" />
                      </div>
                      <span style={{ fontWeight: '700', fontSize: '0.82rem' }}>AI Agent Copilot</span>
                    </div>
                    <div style={{ background: 'var(--bg-tertiary)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      <span style={{ color: '#a78bfa', fontWeight: '600' }}>Orchestrator:</span> Routing code analysis to <span style={{ color: '#38bdf8' }}>Coding Agent</span>... Refactored with 0 errors!
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 10px', background: 'var(--bg-primary)', borderRadius: '8px', border: '1px solid var(--border-color)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    <span>Ask agents anything...</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Stats */}
        <div id="stats" className="stats-bar animate-fade-in" style={{ animationDelay: '0.5s', marginTop: '0' }}>
          {STATS.map((s, i) => (
            <div key={i} className="stat-item">
              <span className="stat-number">{s.number}</span>
              <span className="stat-label">{s.label}</span>
            </div>
          ))}
        </div>

        {/* Features */}
        <section id="features" className="features-section">
          {FEATURES.map((f, i) => (
            <div
              key={i}
              className="glass-card feature-card animate-fade-in"
              style={{ animationDelay: `${0.1 * i + 0.2}s` }}
            >
              <div className="feature-icon" style={{ background: `color-mix(in srgb, ${f.color} 13%, transparent)`, borderColor: `color-mix(in srgb, ${f.color} 25%, transparent)` }}>
                <f.icon size={24} color={f.color} />
              </div>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          ))}
        </section>
      </main>

      {/* ── Footer ── */}
      <footer className="landing-footer">
        <p>© {new Date().getFullYear()} {BRAND.name}</p>
      </footer>
    </div>
  );
}
