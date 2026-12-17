import { Aes256Gcm, CipherSuite, HkdfSha256 } from "npm:@hpke/core@1.10.1";
import { XWing } from "npm:@hpke/hybridkem-x-wing@0.7.1";

export const suite = new CipherSuite({ kem: new XWing(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });
