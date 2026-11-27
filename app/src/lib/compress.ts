// Optional on-device compression to ~720p before upload. react-native-compressor is a native module:
// present in EAS/dev-client builds, absent in Expo Go. Any failure falls back to uploading the original file.
export async function compressVideo(uri: string, onProgress: (p: number) => void): Promise<string> {
  try {
    const mod = require('react-native-compressor');
    const out: string = await mod.Video.compress(uri, { compressionMethod: 'auto', maxSize: 1280 }, (p: number) => onProgress(p));
    return out || uri;
  } catch {
    return uri;
  }
}
