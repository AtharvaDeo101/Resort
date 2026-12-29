import { Component, type ReactNode } from 'react'

/**
 * A fault while drawing one screen shows a few plain words here, with a way on, where it used to leave a blank white page.
 * Give it a `key` that changes with the address, so going to another screen clears it.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode; whole?: boolean }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error('This screen could not be drawn:', error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className={`mx-auto max-w-xl space-y-4 p-4 text-stone-900 ${this.props.whole ? 'pt-16' : 'pt-8'}`}>
        <h1 className="text-xl font-bold text-primary-dark">This page could not be shown</h1>
        <p>Something on it went wrong. Your records are as they were: nothing was changed or deleted.</p>
        <div className="flex flex-wrap gap-2">
          <a href="#/home" className="btn btn-primary" onClick={() => this.setState({ failed: false })}>
            Go to Home
          </a>
          <button type="button" className="btn" onClick={() => location.reload()}>
            Load the page again
          </button>
        </div>
        <p className="text-sm text-stone-600">If it happens again, make a backup in Settings and tell whoever looks after the app what you were doing.</p>
      </div>
    )
  }
}
