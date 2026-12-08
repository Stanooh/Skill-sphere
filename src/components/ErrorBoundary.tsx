'use client';

import { Component, type ReactNode, type ErrorInfo } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Application error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', padding: '2rem', fontFamily: 'system-ui, sans-serif', color: 'var(--text-primary)', background: 'var(--background)' }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 600, marginBottom: '1rem' }}>
            Something went wrong
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            The app encountered an error while loading. Try clearing your browser&apos;s local storage
            and refreshing the page.
          </p>
          <pre style={{
            background: 'var(--surface-card)',
            color: 'var(--text-secondary)',
            border: '1px solid var(--border)',
            padding: '1rem',
            borderRadius: '0.5rem',
            fontSize: '0.875rem',
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
          }}>
            {this.state.error?.message ?? 'Unknown error'}
          </pre>
          <button
            onClick={() => {
              try {
                localStorage.clear();
              } catch {
                // ignore
              }
              window.location.reload();
            }}
            style={{
              marginTop: '1rem',
              padding: '0.5rem 1rem',
              background: 'var(--brand)',
              color: 'var(--on-brand)',
              border: 'none',
              borderRadius: '0.375rem',
              cursor: 'pointer',
              fontSize: '0.875rem',
            }}
          >
            Clear storage and reload
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
