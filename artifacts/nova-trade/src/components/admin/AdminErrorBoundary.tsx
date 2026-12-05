import { Component, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
}

export default class AdminErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, componentStack: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, componentStack: null };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('AdminPanel error:', error, info);
    this.setState({ componentStack: info.componentStack ?? null });
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, componentStack: null });
  };

  render() {
    if (this.state.hasError) {
      const isDev = import.meta.env.DEV;
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center">
          <div className="w-16 h-16 rounded-full bg-bear/10 flex items-center justify-center mb-4">
            <AlertTriangle className="w-8 h-8 text-bear" />
          </div>
          <h2 className="text-lg font-bold text-ink mb-2">Company panel failed to load</h2>
          <p className="text-sm text-ink-soft/60 max-w-md mb-4">
            An unexpected error occurred while rendering the company panel. Try reloading the section.
          </p>
          {this.state.error && (
            <pre className="text-xs text-bear/70 bg-bear/5 border border-bear/20 rounded-lg p-3 max-w-lg overflow-auto mb-4 text-left">
              {this.state.error.message}
              {this.state.error.stack && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-bear/50 hover:text-bear/70">Stack trace</summary>
                  <pre className="mt-1 whitespace-pre-wrap text-[10px] text-bear/50">{this.state.error.stack}</pre>
                </details>
              )}
              {isDev && this.state.componentStack && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-bear/50 hover:text-bear/70">Component stack</summary>
                  <pre className="mt-1 whitespace-pre-wrap text-[10px] text-bear/50">{this.state.componentStack}</pre>
                </details>
              )}
            </pre>
          )}
          <button
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-semibold text-sm hover:shadow-lg transition-all"
          >
            <RefreshCw className="w-4 h-4" /> Try Again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
