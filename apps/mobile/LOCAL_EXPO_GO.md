# Run FAC MART locally with Expo Go

The Expo Go app must be able to reach the API over your local network.

1. Start the API bound to your computer's LAN interfaces. Set `HOST=0.0.0.0` in `apps/api/.env`, keep `PORT=4000`, and run the existing API dev command.
2. Find your computer's Wi-Fi/LAN IPv4 address (for example `192.168.1.24`). The phone and computer must be on the same network.
3. Create `apps/mobile/.env` with:

   ```dotenv
   EXPO_PUBLIC_API_URL=http://192.168.1.24:4000
   ```

   Replace the example address with the computer's actual LAN address. Do not use `localhost` on a physical phone; it points to the phone itself. Android emulators can use the built-in `http://10.0.2.2:4000` default.

4. Restart Expo after changing the environment file, then run `npm run dev:mobile` from the workspace root and scan the Expo Go QR code.
5. Open the API health URL from the phone browser first. If it does not load, check the computer firewall and confirm the API is listening on `0.0.0.0:4000`.

Emergency request and offer updates use the local API and the existing in-app alert flow. The mobile emergency screen refreshes while it is open. Expo Go does not provide a custom native alarm service or permission to override device silent/DND settings; this setup does not claim those alerts work while the app is suspended.
