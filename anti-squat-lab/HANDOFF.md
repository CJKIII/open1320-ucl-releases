# Handoff: finish permanent signing and ship Anti-Squat Lab 1.0.3

For a Claude Code session running on the owner's computer, with `gh` signed in to GitHub.

## Where things stand

- Repo `CJKIII/open1320-ucl-releases`, branch **`ccr-f2cd5024-ymhxz8`**. Work only on that branch and
  open no pull request unless the owner asks for one.
- The app lives in `anti-squat-lab/` (see `README.md` there). `.github/workflows/anti-squat-lab-apk.yml`
  builds the Android APK on pushes to that branch that touch `anti-squat-lab/**`. It publishes a GitHub
  release named `anti-squat-lab-v1.0.<run number>`. Releases 1.0.1 and 1.0.2 exist and were signed
  with one-off keys.
- A permanent signing key is committed encrypted at `anti-squat-lab/android/signing/release.jks.gpg`
  (see the README beside it). The workflow decrypts it with the repository secret
  **`ASL_SIGNING_PASSPHRASE`** and checks the signer certificate
  (`76c92b34042e02e2c45c6ca1bd54759d8f9ab86af75fe3b33f42340efd245db9`). It stops before publishing if
  the secret is missing. That secret has not been added yet.

## What's left

1. **Find the passphrase file.** The owner saved `anti-squat-lab-signing-passphrase.txt` from the
   cloud session. Ask where it is if they haven't said. The value is on the line starting
   `Secret value:`. Never print it, echo it, commit it, or paste it into the chat.
2. **Check GitHub access.** Run `gh auth status`. Setting a repository secret needs admin rights on
   the repo.
3. **Optional: check the passphrase unlocks the key** (only if `gpg` is installed):
   ```sh
   sed -n 's/^Secret value:  //p' "$PASSFILE" | tr -d '\r\n' |
     gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 0 --decrypt -o /dev/null \
       anti-squat-lab/android/signing/release.jks.gpg && echo "passphrase OK"
   ```
4. **Add the secret** straight from the file, so the value never shows on screen:
   ```sh
   sed -n 's/^Secret value:  //p' "$PASSFILE" | tr -d '\r\n' |
     gh secret set ASL_SIGNING_PASSPHRASE --repo CJKIII/open1320-ucl-releases
   gh secret list --repo CJKIII/open1320-ucl-releases   # should list ASL_SIGNING_PASSPHRASE
   ```
5. **Start build 1.0.3:**
   ```sh
   gh workflow run anti-squat-lab-apk.yml --repo CJKIII/open1320-ucl-releases --ref ccr-f2cd5024-ymhxz8
   ```
   GitHub may refuse that because the workflow isn't on the default branch yet. If it does, push a
   small real change under `anti-squat-lab/` on the branch instead, not an empty commit. For example,
   add a line to `anti-squat-lab/RELEASE_NOTES.md` saying builds from 1.0.3 on install over each other.
6. **Watch the run and confirm the release:**
   ```sh
   RUN=$(gh run list --repo CJKIII/open1320-ucl-releases --workflow anti-squat-lab-apk.yml \
         --branch ccr-f2cd5024-ymhxz8 -L 1 --json databaseId -q '.[0].databaseId')
   gh run watch "$RUN" --repo CJKIII/open1320-ucl-releases --exit-status
   gh release list --repo CJKIII/open1320-ucl-releases -L 3
   ```
   The step "Check the APK is signed with the permanent key" must pass. If the run fails at
   "Signing key", the secret is missing or misspelled. If it fails at the certificate check, the
   wrong passphrase or key was used. Fix that rather than changing the expected digest.
7. **Tell the owner** to open https://github.com/CJKIII/open1320-ucl-releases/releases/latest on
   their phone. They uninstall 1.0.2 one last time, then install the new APK. From then on, every
   build installs over the last one and keeps their saved setup.

## Rules

- The passphrase and any decrypted `.jks` stay off the repo and out of the chat. Delete decrypted copies.
- Push only to `ccr-f2cd5024-ymhxz8`.
