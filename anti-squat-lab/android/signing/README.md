# Release signing key

`release.jks.gpg` is the app's permanent signing key (PKCS12, alias `asl`, RSA 4096, valid to 2056),
encrypted with GPG AES-256. The passphrase is never committed: it lives only in the
`ASL_SIGNING_PASSPHRASE` repository secret, which also unlocks the keystore itself.

Certificate SHA-256: `76:C9:2B:34:04:2E:02:E2:C4:5C:6C:A1:BD:54:75:9D:8F:9A:B8:6A:F7:5F:E3:B3:3F:42:34:0E:FD:24:5D:B9`

The Android workflow decrypts it, signs the APK, and checks that the APK carries this certificate.
Every build signed with it installs over the previous one. If the key or passphrase were lost, the
next build would need a new key and one uninstall on the phone.
