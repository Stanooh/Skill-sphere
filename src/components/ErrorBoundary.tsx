'use client';

import { Component, type ReactNode, type ErrorInfo } from 'react';
import { toast } from '@/lib/toast';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Application error:', error, errorInfo);
    toast.error('An unexpected error occurred. Please refresh the page.');
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', padding: '2rem', fontFamily: 'var(--font-body)', color: 'var(--text-primary)', background: 'var(--background)' }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 600, marginBottom: '1rem' }}>
            Something went wrong
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            The app encountered an unexpected error. Please refresh the page to continue.
          </p>
          <button
            onClick={() => {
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
            Reload application
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
