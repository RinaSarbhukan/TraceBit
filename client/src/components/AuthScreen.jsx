import { LandingPage } from './LandingPage.jsx'

export function AuthScreen({ initialError = '', theme = 'light', onToggleTheme, onAuthenticated }) {
  return (
    <LandingPage
      initialError={initialError}
      theme={theme}
      onToggleTheme={onToggleTheme}
      onAuthenticated={onAuthenticated}
    />
  )
}
