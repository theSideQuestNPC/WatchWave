// Isolates one page section so a runtime error in one row/card can't crash
// the whole page. Falls back to ErrorState with a reset button.
import { Component, type ReactNode } from "react";
import { ErrorState } from "./ErrorState";

interface Props {
  title?: string;
  children: ReactNode;
}
interface State {
  error: Error | null;
  count: number;
}

export class SectionBoundary extends Component<Props, State> {
  state: State = { error: null, count: 0 };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    // eslint-disable-next-line no-console
    console.error("[ww] section error", error);
  }
  reset = () => this.setState((s) => ({ error: null, count: s.count + 1 }));
  render() {
    if (this.state.error) {
      return (
        <ErrorState
          title={
            this.props.title ? `Couldn't load "${this.props.title}"` : "Couldn't load this section"
          }
          onRetry={this.reset}
          failureCount={this.state.count}
          compact
        />
      );
    }
    return this.props.children;
  }
}
