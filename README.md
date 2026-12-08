# Knowky 🧠⭐

A fun general-knowledge app for kids aged 5–13, in a sky-blue theme.

- **Knowky Facts:** 400 fact cards (10 topics × 40) in a swipeable card stack. Each card is 30% real photo and 70% text, split into the main fact and a "Learn more" explanation. There are no pop-ups.
  - **Swipe up** for the next card and **swipe down** to go back.
  - **Swipe left** to save a card to your Profile and **swipe right** to share it.
  - Every new fact you view earns **+1 ⭐**.
- **Trivia:** every game is **20 questions in 30 seconds**, and the most correct answers wins.
  - **Global Topics:** type a topic (like "Planets") and post it, or join a topic someone else posted.
  - **Random Trivia:** mixed questions against another player.
  - **Solo Mode:** play alone on any topic.
- **Trophies 🏆** depend on how well you play:
  - A win earns +10, plus 2 for every answer you win by.
  - A draw earns +3.
  - A loss takes away 3, plus 1 for every answer you lose by (at most −15).
  - Solo games earn +1 trophy for every 2 correct answers.
- **Profile:** your name, avatar, streak counter, a 7-day streak meter, stats, saved facts and recent games.

> **No database:** Knowky has no server and no account. A small record (stars, trophies, saved facts and the days you opened the app) is kept only on the phone, because the streak and saved facts need to remember earlier days. The other Trivia players are simulated on the phone.

> **Pictures:** when GitHub builds the APK, it downloads real photos from Wikipedia / Wikimedia Commons (`scripts/fetch-images.mjs`) and packs them into the app, so they work offline. Each photo shows its creator and licence. If a photo couldn't be downloaded, the app tries to load it online, otherwise it shows a coloured placeholder.

> **Fonts:** "Feather Bold" and "Duolingo Sans" are Duolingo's own fonts and can't be shared freely, so the app uses the free look-alikes **Baloo 2** and **Nunito**. If you have licensed copies, name them `feather-bold.woff2` and `duolingo-sans.woff2`, put them in `www/fonts/`, and the app will use them automatically.

## Updating an existing GitHub repository
If you already uploaded an older version of Knowky:
1. Unzip the new `knowky.zip` and turn on **hidden items** in File Explorer.
2. On GitHub, open your repository and click **Add file → Upload files**.
3. Drag **everything inside** the `knowky` folder onto the page, including `.github`, `android`, `scripts`, `www`, `package.json` and `package-lock.json`. Files with the same name get replaced.
4. Click **Commit changes**. A new build starts on its own, and the new APK appears under **Releases** in about 10 minutes.

---

## Get the APK using GitHub (no Android Studio needed)

GitHub builds the APK for you for free with **GitHub Actions**. The file `.github/workflows/build-apk.yml` contains the build instructions.

### Step 1: Create a GitHub account and an empty repository
1. Go to <https://github.com> and sign up, or log in.
2. Click the **+** at the top right, then **New repository**.
3. Name it `knowky`. Choose **Public** (unlimited free builds) or **Private** (2,000 free build minutes a month, which is plenty).
4. **Don't** tick "Add a README", ".gitignore" or "license". Leave it empty.
5. Click **Create repository**.

### Step 2: Put the code on GitHub
Pick **one** of the options below.

#### Option A: Upload in the browser (easiest)
1. Unzip `knowky.zip` on your computer. You'll get a folder called `knowky`.
2. **Show hidden files**, because the important `.github` folder starts with a dot and is hidden by default:
   - **Windows:** in File Explorer, go to **View → Show → Hidden items**.
   - **Mac:** in Finder, press **Cmd + Shift + .** (full stop).
3. On your new repository page, click the link **"uploading an existing file"**.
4. Open the `knowky` folder, select **everything inside it** (`.github`, `android`, `www`, `package.json`, and so on), and drag it onto the GitHub page. Drag the files *inside* the folder, not the `knowky` folder itself.
5. Wait for the upload to finish, then click **Commit changes**.
6. **Check:** the repository's file list should show a `.github` folder. If it doesn't:
   1. Click **Add file → Create new file**.
   2. In the name box, type `.github/workflows/build-apk.yml`. The slashes create the folders.
   3. Open `knowky/.github/workflows/build-apk.yml` from the zip in Notepad or TextEdit, copy everything, and paste it into GitHub.
   4. Click **Commit changes**.

#### Option B: Use Git on the command line
Install Git from <https://git-scm.com>, then open a terminal inside the unzipped `knowky` folder:

```bash
git init
git add .
git commit -m "Knowky app"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/knowky.git
git push -u origin main
```
Replace `YOUR-USERNAME` with your GitHub username. If Git asks for a password, use a **Personal Access Token**, not your account password. To make one, go to GitHub **Settings → Developer settings → Personal access tokens**. GitHub Desktop (<https://desktop.github.com>) also works if you prefer clicking to typing.

### Step 3: Let GitHub build the APK
1. Open the **Actions** tab of your repository.
2. If GitHub asks, click **"I understand my workflows, go ahead and enable them"**.
3. The build **Build Knowky APK** starts automatically after every upload or push. To start one by hand, click **Build Knowky APK → Run workflow**.
4. Wait about 5–12 minutes until it shows a green ✅. The "Download real pictures" step takes a couple of minutes.

### Step 4: Download the APK
Use either of these:
- **Releases (direct APK):** on the repository's main page, look at the right side for **Releases**. Open **Knowky build N** and download **Knowky.apk**.
- **Actions tab:** click the finished run, scroll to **Artifacts**, and download **Knowky-APK**. It comes as a `.zip`, so unzip it to get `Knowky.apk`.

### Step 5: Install it on an Android phone
1. Copy `Knowky.apk` to the phone, or download it on the phone directly from the Releases page.
2. Tap the file. If Android asks, allow **"Install unknown apps"** for your browser or Files app.
3. Google Play Protect may say the app is from an unknown developer. Tap **More details → Install anyway**. This is normal for apps that aren't from the Play Store.
4. Open **Knowky** 🎉

---

## Making changes
- **Facts:** edit `www/js/data-facts.js`. Each fact is `[Wikipedia article for the picture, fact, explanation]`.
- **Trivia questions and topics:** edit `www/js/data-questions.js`. Write the correct answer first; the app shuffles the options. Each topic needs at least 20 questions. The `keywords` list controls which typed topics map to it, and `cover` is the Wikipedia article used for the topic's picture.
- **Design:** edit `www/css/styles.css`.
- **App logic:** edit `www/js/app.js`.

To preview changes on your computer, open `www/index.html` in Chrome. Use the arrow keys to swipe cards; pictures appear only in the built app, or after running `npm install` and `npm run images`. Press F12 and turn on the phone view with the device toolbar. Commit or push the changes and GitHub builds a new APK automatically.

## Troubleshooting
| Problem | Fix |
|---|---|
| Nothing appears in the Actions tab | The `.github/workflows/build-apk.yml` file is missing. Follow Step 2 → Option A → point 6. |
| Build fails at "Publish APK on the Releases page" with *Resource not accessible by integration* | Go to repository **Settings → Actions → General → Workflow permissions**, choose **Read and write permissions**, save, and re-run the build. Even when this step fails, you can still download the APK from **Artifacts**. |
| Build fails at "Install packages" | Make sure both `package.json` and `package-lock.json` were uploaded. |
| "App not installed" on the phone | Uninstall any older Knowky first, then install again. |

## Notes
- The APK is a **debug build**. It's fine for installing and sharing, but the Google Play Store needs a *signed release build* (`.aab`) instead.
- Built with plain HTML/CSS/JavaScript, wrapped as an Android app with [Capacitor](https://capacitorjs.com).

## Project structure
```
knowky/
├── .github/workflows/build-apk.yml   ← GitHub builds the APK with this
├── scripts/fetch-images.mjs          ← downloads the Wikipedia photos during the build
├── android/                          ← Android project (sky-blue icon & splash)
├── www/                              ← the app itself
│   ├── index.html
│   ├── css/styles.css
│   ├── fonts/                        ← bundled fonts (works offline)
│   └── js/
│       ├── app.js                    ← all app logic
│       ├── data-facts.js             ← 400 fact cards (10 topics × 40)
│       ├── data-questions.js         ← 10 topics × 20 trivia questions
│       ├── image-manifest.js         ← filled in automatically during the build
│       └── vendor/                   ← Capacitor runtime (back button, share sheet)
├── capacitor.config.json
├── package.json / package-lock.json
└── README.md
```
