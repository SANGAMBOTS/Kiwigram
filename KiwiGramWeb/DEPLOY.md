# KiwiGram Web on Vercel

1. Extract the source ZIP and push the extracted files to your own repository. Keep package.json and vercel.json at the same level.
2. Import that repository into Vercel. Select the directory containing vercel.json as the project root. Choose Node.js 24.x and leave the build settings from vercel.json in place.
3. Register your own Telegram application at https://my.telegram.org/apps and set TELEGRAM_API_ID and TELEGRAM_API_HASH in the Vercel project environment for the environments you deploy. Use the numeric ID and 32-character hash without quotes. Never supply a personal session, login code, password or bot token.
4. Deploy. Vercel supplies the deployment hostname. For a custom production domain, set BASE_URL to its full HTTPS origin in Production and redeploy.
5. Open the HTTPS URL on mobile. Android and iOS start with phone login. Desktop offers a phone login button on the QR page. Use Telegram's normal verification and two-step password flow.

The app is an independent Telegram client. Browser builds include the application ID and hash in downloadable JavaScript. Environment variables keep them out of the source repository, but cannot hide them in the deployed client. Use a dedicated app registration. Only publish on a domain you control. Do not add code or analytics that record login data.

The build uses npm ci and npm run build:vercel. Output goes to kiwi-dist. No Android project is required. Keep the license, notices and corresponding source available when distributing this modified client.
