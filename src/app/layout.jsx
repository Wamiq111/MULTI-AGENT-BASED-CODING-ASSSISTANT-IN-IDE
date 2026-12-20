import Script from 'next/script';
import '../index.css';
import '../styles/ide.css';

export const metadata = {
  title: 'Multi Agent Based Coding Assistant in IDE',
  description: 'AI-powered IDE with specialized coding, debugging, testing, review and documentation agents.',
  icons: { icon: '/favicon.svg' },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <Script
          id="theme-bootstrap"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var saved = localStorage.getItem('ide_theme');
                  if (saved === 'light' || saved === 'dark') {
                    document.documentElement.setAttribute('data-theme', saved);
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        <script
          id="network-noise-filter"
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                // A request that fails because the server restarted or the network dropped is already
                // handled in the UI (reconnect notices). Keep it out of the "Issues" overlay.
                window.__ideNoiseFilter = true;
                window.addEventListener('unhandledrejection', function(e) {
                  var r = e.reason;
                  var msg = r && r.message ? String(r.message) : String(r || '');
                  var transient = (r && r.name === 'AbortError') ||
                    (r instanceof TypeError && /failed to fetch|networkerror|load failed|network request failed/i.test(msg));
                  if (transient) { e.preventDefault(); e.stopImmediatePropagation(); }
                }, true);
              })();
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
