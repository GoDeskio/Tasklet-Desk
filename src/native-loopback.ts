import TcpSocket from 'react-native-tcp-socket';
import { inspectLoopbackOAuthRequest } from './native-auth-utils.mjs';

const CALLBACK_PATH = '/oauth/callback';
const SIGN_IN_TIMEOUT_MS = 3 * 60 * 1000;
const SOCKET_TIMEOUT_MS = 10 * 1000;

export type LoopbackCallbackListener = {
  ready: Promise<string>;
  result: Promise<URL>;
  close: () => Promise<void>;
};

/** Start a one-shot, state-checked OAuth callback listener on device loopback only. */
export function startLoopbackOAuthCallback(expectedState: string): LoopbackCallbackListener {
  let settled = false;
  let listening = false;
  let redirectUri = '';
  let resolveCallback!: (url: URL) => void;
  let rejectCallback!: (error: Error) => void;
  let resolveReady!: (url: string) => void;
  let rejectReady!: (error: Error) => void;
  let timeout: ReturnType<typeof setTimeout>;

  const result = new Promise<URL>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });
  // Prevent an unhandled rejection if the native listener fails before the SDK
  // starts its first handshake; the caller still awaits the same promise.
  void result.catch(() => undefined);
  const ready = new Promise<string>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  let server!: ReturnType<typeof TcpSocket.createServer>;

  const fail = (error: Error) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    rejectCallback(error);
  };
  timeout = setTimeout(() => fail(new Error('Tasklet sign-in timed out. Start again.')), SIGN_IN_TIMEOUT_MS);

  server = TcpSocket.createServer((socket) => {
    let requestText = '';
    let responded = false;
    const respond = (status: number) => {
      if (responded) return;
      responded = true;
      const messages: Record<number, string> = {
        200: '<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Sign-in complete</title><p>Sign-in response received.</p><p><a href="tasklets-godesk://oauth/complete">Return to Tasklets by: GoDesk</a></p>',
        400: '<!doctype html><meta charset="utf-8"><title>Sign-in could not be verified</title><p>This sign-in response could not be verified. Return to the app and try again.</p>',
        404: '<!doctype html><meta charset="utf-8"><title>Not found</title><p>This sign-in address was not found.</p>',
        405: '<!doctype html><meta charset="utf-8"><title>Unsupported request</title><p>This sign-in request is not supported.</p>',
        431: '<!doctype html><meta charset="utf-8"><title>Request too large</title><p>This sign-in request was too large.</p>',
      };
      const body = messages[status] ?? '<!doctype html><meta charset="utf-8"><title>Sign-in failed</title><p>Sign-in could not be completed.</p>';
      const reasons: Record<number, string> = { 200: 'OK', 400: 'Bad Request', 404: 'Not Found', 405: 'Method Not Allowed', 431: 'Request Header Fields Too Large' };
      socket.end(
        `HTTP/1.1 ${status} ${reasons[status] ?? 'Bad Request'}\r\n` +
        'Content-Type: text/html; charset=utf-8\r\n' +
        'Cache-Control: no-store\r\n' +
        'Pragma: no-cache\r\n' +
        'Referrer-Policy: no-referrer\r\n' +
        "Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'\r\n" +
        'X-Content-Type-Options: nosniff\r\n' +
        'Connection: close\r\n' +
        `Content-Length: ${body.length}\r\n\r\n${body}`,
      );
    };

    socket.setEncoding('utf8');
    socket.setTimeout(SOCKET_TIMEOUT_MS, () => socket.destroy());
    socket.on('data', (data) => {
      if (responded || settled) return;
      requestText += typeof data === 'string' ? data : data.toString('utf8');
      if (requestText.length > 16_384) {
        respond(431);
        return;
      }
      if (!requestText.includes('\r\n\r\n')) return;
      const inspected = inspectLoopbackOAuthRequest(requestText, redirectUri, expectedState);
      if (inspected.kind === 'incomplete') return;
      if (inspected.kind === 'reject') {
        respond(inspected.status);
        return;
      }
      respond(200);
      settled = true;
      clearTimeout(timeout);
      resolveCallback(new URL(inspected.callbackUrl));
    });
    socket.on('error', () => undefined);
  });

  server.once('error', (error) => {
    rejectReady(error);
    fail(new Error('Could not start secure sign-in on this device.'));
  });
  server.listen({ port: 0, host: '127.0.0.1' }, () => {
    listening = true;
    const address = server.address();
    if (!address || typeof address !== 'object' || !('port' in address) || typeof address.port !== 'number' || address.port < 1) {
      const error = new Error('Could not start secure sign-in on this device.');
      rejectReady(error);
      fail(error);
      return;
    }
    redirectUri = `http://127.0.0.1:${address.port}${CALLBACK_PATH}`;
    resolveReady(redirectUri);
  });

  return {
    ready,
    result,
    close: async () => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        rejectCallback(new Error('Tasklet sign-in was closed.'));
      }
      if (!listening) return;
      await new Promise<void>((resolve) => {
        server.close(() => {
          listening = false;
          resolve();
        });
      });
    },
  };
}
