/**
 * Unexpected errors (UI_SPEC §12): never a stack trace on screen. The story's
 * text lives in the store, outside React, so it is saved as usual; "Copy
 * details" gives the developer what they need.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { session } from './sessionInstance';

interface State {
  error?: Error;
  details?: string;
  copied?: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode; onLeave: () => void }, State> {
  override state: State = {};

  static getDerivedStateFromError(error: Error): State {
    return { error, copied: false };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    const details = [
      `${error.name}: ${error.message}`,
      error.stack ?? '',
      'Component stack:',
      info.componentStack ?? '',
      `Page: ${window.location.href}`,
      `Browser: ${navigator.userAgent}`,
      `Time: ${new Date().toISOString()}`,
    ].join('\n');
    this.setState({ details });
    // Write the latest text now (and record a version), in case the page is closed.
    void session.saveNow();
  }

  override render() {
    if (!this.state.error) return this.props.children;
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(this.state.details ?? String(this.state.error));
        this.setState({ copied: true });
      } catch {
        this.setState({ copied: false });
      }
    };
    return (
      <div className="crash" role="alert" data-testid="crash">
        <h2>Something went wrong. Your work is saved in Versions.</h2>
        <p className="muted">
          Try again to go back to the story. If it happens again, copy the details and send them to
          the developer.
        </p>
        <div className="actions">
          <button
            type="button"
            className="btn primary"
            onClick={() => this.setState({ error: undefined, details: undefined })}
          >
            Try again
          </button>
          <button type="button" className="btn" onClick={() => void copy()}>
            {this.state.copied ? 'Copied' : 'Copy details'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              this.setState({ error: undefined, details: undefined });
              this.props.onLeave();
            }}
          >
            Back to the start screen
          </button>
        </div>
      </div>
    );
  }
}
