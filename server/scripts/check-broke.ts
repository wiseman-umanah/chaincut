// Zero-cost check: a wallet with no USDC is refused by the facilitator for lack of funds (and nothing crashes).
import { x402Client } from '@x402/core/client';
import { x402HTTPClient } from '@x402/core/http';
import { ExactSvmScheme } from '@x402/svm/exact/client';
import { Api, newKeypair, toSigner } from './lib.js';
const BASE = process.env.BASE ?? 'http://localhost:4100';
const cfg: any = await (await fetch(`${BASE}/api/config`)).json();
const kp = newKeypair(); const api = new Api(BASE);
await api.login(kp);
await api.call('POST', '/api/profile', { name: 'Broke', handle: `broke${Date.now().toString(36).slice(-6)}` });
const fd = new FormData(); fd.set('kind', 'photo'); fd.set('position', '0'); fd.set('name', 'p.jpg');
const proj = (await api.call('POST', '/api/projects', { name: 'x' })).json;
fd.set('file', new Blob([Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AQB//2Q==', 'base64')], { type: 'image/jpeg' }), 'p.jpg');
const up = await api.call('POST', `/api/projects/${proj.id}/clips`, fd);
console.log('upload', up.status, up.json?.error?.message ?? '');
const client = new x402HTTPClient(x402Client.fromConfig({ schemes: [{ network: cfg.caip2, client: new ExactSvmScheme((await toSigner(kp)) as any, { rpcUrl: cfg.rpcUrl } as any) }], spendControls: { maxAmountPerPayment: '$5' } } as any));
const first = await api.call('POST', `/api/projects/${proj.id}/render`, {});
console.log('first', first.status);
try {
  const payload = await client.createPaymentPayload(client.getPaymentRequiredResponse((n) => first.headers.get(n), first.json));
  const paid = await api.call('POST', `/api/projects/${proj.id}/render`, {}, { headers: client.encodePaymentSignatureHeader(payload) as any });
  console.log('paid', paid.status, paid.json?.error?.message);
  const crashed = /not a function/.test(paid.json?.error?.message ?? '');
  console.log(paid.status === 402 && !crashed ? 'PASS  broke wallet refused by the facilitator, no crash' : 'FAIL');
} catch (e: any) { console.log('client refused before sending:', e.message); }
