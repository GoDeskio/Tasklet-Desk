/** Only Tasklet's HTTPS dashboard and its subdomains may stay inside the app WebView. */
export function isTrustedDashboardUrl(raw) {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    return url.protocol === 'https:' && (url.port === '' || url.port === '443') &&
      !url.username && !url.password && (host === 'tasklet.ai' || host.endsWith('.tasklet.ai'));
  } catch {
    return false;
  }
}
