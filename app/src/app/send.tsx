import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Modal, Pressable, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { C, F } from '../ui/theme';
import { Btn, Cap, Chip, Field, Group, Pop, Screen, TextBtn, T, TileIc, Title } from '../ui/kit';
import { PageNav } from '../ui/page';
import { MOCK } from '../api/client';
import { loadWallet, needConfig } from '../state/actions';
import { confirmAction, toast, useApp } from '../state/store';
import { requireSigner } from '../wallet/keystore';
import { Balances, explorerTx, fetchBalances, fromAtomic, isSolAddress, makeRpc, sendTransfer, toAtomic } from '../wallet/chain';
import { shortAddr } from '../lib/format';

const FEE_LAMPORTS = 5000n;
const ATA_RENT = 2_039_280n;

export default function Send() {
  const router = useRouter();
  const address = useApp((s) => s.address) ?? '';
  const wallet = useApp((s) => s.wallet);
  const [asset, setAsset] = useState<'USDC' | 'SOL'>('USDC');
  const [amt, setAmt] = useState('');
  const [to, setTo] = useState('');
  const [bal, setBal] = useState<Balances | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ sig: string; text: string } | null>(null);
  const [scan, setScan] = useState(false);
  const [perm, askPerm] = useCameraPermissions();

  const refreshBal = useCallback(async () => {
    try {
      const cfg = await needConfig();
      if (MOCK) { const w = await loadWallet(); if (w) setBal({ usdcMicro: BigInt(w.usdcMicro), lamports: BigInt(w.solLamports) }); return; }
      setBal(await fetchBalances(makeRpc(cfg.rpcUrl), address, cfg.usdcMint));
    } catch { if (wallet) setBal({ usdcMicro: BigInt(wallet.usdcMicro), lamports: BigInt(wallet.solLamports) }); }
  }, [address, wallet]);
  useEffect(() => { refreshBal(); }, [refreshBal]);

  const dec = asset === 'USDC' ? 6 : 9;
  const atomic = toAtomic(amt, dec);
  const avail = bal ? (asset === 'USDC' ? bal.usdcMicro : bal.lamports) : 0n;
  const maxSend = asset === 'SOL' ? (avail > FEE_LAMPORTS ? avail - FEE_LAMPORTS : 0n) : avail;
  const solForFee = bal ? bal.lamports >= FEE_LAMPORTS + (asset === 'USDC' ? ATA_RENT : 0n) : true;
  const addrOk = isSolAddress(to) && to.trim() !== address;
  const over = atomic > maxSend;
  const err = !bal ? '' : over ? 'That is more than your balance' : atomic > 0n && asset === 'USDC' && !solForFee ? 'You need a little SOL for the network fee. Use the SOL faucet in Receive.' : to && !addrOk ? (to.trim() === address ? 'That is your own address' : 'Not a valid Solana address') : '';
  const ready = atomic > 0n && !over && addrOk && solForFee;

  const submit = async () => {
    const ok = await confirmAction({
      title: `Send ${amt} ${asset}`,
      rows: [['To', shortAddr(to.trim(), 6, 6)], ['Amount', `${amt} ${asset}`], ['Network fee', '≈ 0.000005 SOL'], ['Network', 'Solana devnet']],
      cta: 'Enter your passcode to send',
    });
    if (!ok) return;
    setBusy(true);
    try {
      let sig: string;
      if (MOCK) { await new Promise((r) => setTimeout(r, 900)); sig = 'MockSendTx111111111111111111111111111111111111111111111111111111111'; }
      else {
        const cfg = await needConfig();
        sig = await sendTransfer({ rpc: makeRpc(cfg.rpcUrl), signer: await requireSigner(), asset, to: to.trim(), amount: atomic, usdcMint: cfg.usdcMint });
      }
      setDone({ sig, text: `${amt} ${asset} is on its way to ${shortAddr(to.trim(), 6, 6)}.` });
      setAmt(''); setTo(''); refreshBal(); loadWallet();
    } catch (e) { toast((e as Error).message || 'Send failed'); }
    setBusy(false);
  };

  const paste = async () => { const t = (await Clipboard.getStringAsync()).trim(); if (t) setTo(t.replace(/^solana:/, '').split('?')[0]); };
  const openScan = async () => { if (!perm?.granted) { const r = await askPerm(); if (!r.granted) { toast('Camera access is needed to scan'); return; } } setScan(true); };

  return (
    <>
      <Screen header={<PageNav />} dock={<Btn label={ready ? `Send ${amt} ${asset}` : 'Send'} disabled={!ready} busy={busy} onPress={submit} />}>
        <Title text={'*Send*'} size={52} accent={C.a2} style={{ marginTop: 10 }} />
        <Cap size={15} style={{ marginTop: 10 }}>Available <T w="m" size={15} color={C.mute} num>{bal ? fromAtomic(avail, dec, asset === 'USDC' ? 2 : 4) : '…'} {asset}</T></Cap>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
          <Chip label="USDC" on={asset === 'USDC'} onPress={() => { setAsset('USDC'); setAmt(''); }} />
          <Chip label="SOL" on={asset === 'SOL'} onPress={() => { setAsset('SOL'); setAmt(''); }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 22 }}>
          <T w="b" size={44} color={C.mute2} ls={-0.05}>{asset === 'USDC' ? '$' : '◎'}</T>
          <TextInput value={amt} onChangeText={(t) => setAmt(t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={C.mute2} accessibilityLabel={`Amount in ${asset}`} style={{ flex: 1, minWidth: 0, padding: 0, fontFamily: F.b, fontSize: 64, letterSpacing: -0.055 * 64, color: C.ink }} />
          <Pressable onPress={() => setAmt(fromAtomic(maxSend, dec))}><T w="s" size={14} color={C.mute}>Max</T></Pressable>
        </View>
        <T w="s" size={13} color={C.mute} style={{ marginTop: 10, marginBottom: 8 }}>To</T>
        <Field value={to} onChangeText={setTo} placeholder="Solana address" autoCapitalize="none" autoCorrect={false} style={{ fontFamily: F.mono }} accessibilityLabel="Recipient Solana address" />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Chip label="Paste" icon="copy" onPress={paste} />
          <Chip label="Scan QR" icon="scan" onPress={openScan} />
        </View>
        <View style={{ minHeight: 22, marginTop: 8 }}><T w="m" size={13} color={C.err}>{err}</T></View>
        <Group>
          {[['Network', 'Solana devnet'], ['Network fee', '≈ 0.000005 SOL'], ['You send', atomic > 0n ? `${amt} ${asset}` : '–']].map(([k, v], i) => (
            <View key={k} style={{ minHeight: 50, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
              <T w="m" size={16} color={C.mute}>{k}</T><T w="s" size={i === 2 ? 20 : 16} num>{v}</T>
            </View>
          ))}
        </Group>
        <T size={14} color={C.mute} style={{ marginTop: 12, lineHeight: 20 }}>{`The fee is paid in SOL by your wallet.${asset === 'USDC' ? ' If the recipient has no USDC account yet, one is created for them (about 0.002 SOL).' : ''} The transaction is signed on this phone and sent straight to Solana devnet.`}</T>
      </Screen>

      <Pop visible={!!done} onClose={() => setDone(null)}>
        <TileIc icon="check" tint={C.a2} size={56} round />
        <Title text={'On its *way*'} size={38} accent={C.a2} />
        <Cap size={15}>{done?.text}</Cap>
        <Btn soft label="View on explorer" onPress={() => done && Linking.openURL(explorerTx(done.sig))} />
        <Btn label="Back home" onPress={() => { setDone(null); router.replace('/home'); }} />
        <TextBtn label="Send another" onPress={() => setDone(null)} style={{ alignSelf: 'center' }} />
      </Pop>

      <Modal visible={scan} animationType="slide" onRequestClose={() => setScan(false)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(r) => { const v = r.data.replace(/^solana:/, '').split('?')[0]; if (isSolAddress(v)) { setTo(v); setScan(false); } }} />
          <View style={{ position: 'absolute', top: 48, left: 16 }}><TextBtn label="Close" color="#fff" onPress={() => setScan(false)} /></View>
          <T w="m" size={15} color="#fff" align="center" style={{ position: 'absolute', bottom: 60, left: 0, right: 0 }}>Point at a Solana address QR code</T>
        </View>
      </Modal>
    </>
  );
}
