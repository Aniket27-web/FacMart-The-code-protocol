import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, componentStack: null };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[FacMart Web ErrorBoundary]', error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? null });
  }

  private handleReset = () => {
    this.setState({ error: null, componentStack: null });
  };

  render() {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="card" style={{ borderColor: '#dc2626', margin: '16px 0' }}>
        <h3 style={{ marginTop: 0, color: '#991b1b' }}>
          {this.props.fallbackTitle ?? 'Something crashed while rendering this section'}
        </h3>
        <div className="alert alert-error" style={{ marginBottom: 10 }}>
          <strong>
            {error.name}: {error.message}
          </strong>
        </div>
        {(error.stack || componentStack) && (
          <pre
            style={{
              background: '#0f172a',
              color: '#f8fafc',
              padding: 10,
              borderRadius: 4,
              fontSize: '0.78rem',
              overflowX: 'auto',
              maxHeight: 220,
            }}
          >
            {error.stack || componentStack}
          </pre>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={this.handleReset}>
            Retry View
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => window.location.reload()}
          >
            Reload Page
          </button>
        </div>
      </div>
    );
  }
}
