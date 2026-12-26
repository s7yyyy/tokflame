const HOME_PATH_RE = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^/\\\s"'`]+/g;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const SECRET_RE = /\b(sk-[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]{16,}|AIza[0-9A-Za-z_-]{20,})\b/g;

export function redactText(input: string): string {
  return input
    .replace(HOME_PATH_RE, "~/<redacted>")
    .replace(EMAIL_RE, "<email>")
    .replace(SECRET_RE, "<secret>");
}

export function redactProjectName(project: string, enabled: boolean): string {
  if (!enabled) return project;
  return "private-repo";
}
