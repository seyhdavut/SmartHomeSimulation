# Smart Home Simulation Studio web sources

The shared [setup and usage guide](../README.md) explains how to build the Java engine and run Studio. The development server uses the Express API, Vite, React and Three.js. The production build is served through the same Express API.

```powershell
npm ci
npm run lint
npm test
npm run build
npm start
```

Build the Java engine from the project root first. Tests run on the system Chrome and Edge browsers and on the Playwright distribution of Firefox. `npx playwright install firefox` and `npm run test:browser` run the browser tests. A Gemini key is optional for local simulation.
