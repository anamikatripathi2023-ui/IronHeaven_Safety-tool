# Ironhaven Safety — Worker App

This is the plain-language worker safety app, packaged as a real deployable web project (Vite + React). It's already been built and tested — `npm install && npm run build` completes cleanly.

## Deploy to Vercel (recommended — same pattern as your portfolio site)

**Option A — GitHub + Vercel dashboard (easiest, auto-redeploys on every push):**
1. Create a new GitHub repo and push this folder to it:
   ```
   git init
   git add .
   git commit -m "Ironhaven worker safety app"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<repo-name>.git
   git push -u origin main
   ```
2. Go to [vercel.com/new](https://vercel.com/new), import that repo.
3. Vercel auto-detects Vite — just click **Deploy**. No config needed.
4. You'll get a live `https://<project>.vercel.app` URL in about a minute.

**Option B — Vercel CLI, no GitHub needed:**
```
npm install -g vercel
cd worker-app
vercel
```
Follow the prompts (log in, confirm the project name) — it deploys straight from your machine and gives you a live URL immediately. Run `vercel --prod` to promote it to your production URL.

## Deploy to Netlify (alternative)
Drag the project folder into [app.netlify.com/drop](https://app.netlify.com/drop) — but since this needs a build step, it's smoother to instead connect the GitHub repo at [app.netlify.com](https://app.netlify.com) and set:
- Build command: `npm run build`
- Publish directory: `dist`

## Run it locally first (optional)
```
npm install
npm run dev
```
Opens at `http://localhost:5173` with hot-reload while you edit.

## Notes
- All sensor, permit, and incident data in the app is simulated client-side — there's no backend to configure or environment variables to set.
- The "Run Demo Scenario" button on the Home tab reliably triggers the compound-risk flow in ~6 seconds — use that for live demos instead of waiting on the ambient random timer.
