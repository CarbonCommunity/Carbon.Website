export interface Env {
  SIGN_INS: RateLimit
  DEVELOPERS: string
  /** The number of the Google Analytics property. */
  PROPERTY: string
  /** The key of the service account that may read it, as the JSON file Google gives out. */
  SERVICE_ACCOUNT?: string
  /** Where made-up numbers come from while developing. Google is not asked at all then. */
  FAKE_GOOGLE?: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET?: string
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET?: string
  SESSION_SECRET?: string
}
