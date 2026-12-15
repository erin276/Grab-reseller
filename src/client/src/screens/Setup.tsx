import type { Health } from "../../../shared/health";

export function Setup({ health, onRetry }: { health: Health | null; onRetry: () => void }) {
  return (
    <div className="app">
      <p className="eyebrow">Setup</p>
      <h1>Grab needs a vision key</h1>
      <p>Photos are read on the server. The key stays in the server environment, never in the phone app.</p>
      <div className="group">
        <h2>Required: one vision key</h2>
        <ul className="link-list">
          <li>
            <code>GEMINI_API_KEY</code> from <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>. Default model{" "}
            <code>gemini-3.5-flash-lite</code>.
          </li>
          <li>
            Or <code>OPENAI_API_KEY</code> from <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">OpenAI</a>. Default model{" "}
            <code>gpt-4.1-mini</code>.
          </li>
        </ul>
        <p className="help">Copy <code>.env.example</code> to <code>.env</code>, fill the key in, and restart the server.</p>
      </div>
      <div className="group">
        <h2>Sold prices</h2>
        <p>
          Set <code>COMPSNIPER_API_KEY</code> from{" "}
          <a href="https://compsniper.com" target="_blank" rel="noreferrer">CompSniper</a> (free plan is 100 requests a month; Starter is $9 for 2,000).{" "}
          <code>SOLDCOMPS_API_KEY</code> is an optional fallback. If neither answers, the price is marked <strong>estimate, no comps</strong>.
        </p>
      </div>
      <div className="group">
        <h2>How many are already listed</h2>
        <ul className="link-list">
          <li>
            eBay active counts use the CompSniper key. A Browse API key (
            <code>EBAY_CLIENT_ID</code> and <code>EBAY_CLIENT_SECRET</code> from a{" "}
            <a href="https://developer.ebay.com/my/keys" target="_blank" rel="noreferrer">Production keyset</a>) is only a fallback.{" "}
            {health?.ebay.configured ? "Configured." : "Not set."}
          </li>
          <li>
            Etsy active counts: <code>ETSY_KEYSTRING</code> and <code>ETSY_SHARED_SECRET</code> from{" "}
            <a href="https://www.etsy.com/developers/your-apps" target="_blank" rel="noreferrer">Your Apps</a>. {health?.etsy.configured ? "Configured." : "Not set."}
          </li>
          <li>Poshmark has no key. Grab reads public search results and shows unavailable if that fails.</li>
        </ul>
      </div>
      <button className="button" type="button" onClick={onRetry}>
        I've added the key — check again
      </button>
    </div>
  );
}

export function PasswordGate({ onSubmit }: { onSubmit: (password: string) => void }) {
  return (
    <div className="app">
      <p className="eyebrow">Locked</p>
      <h1>Password</h1>
      <p>This Grab server asks for the password in <code>APP_PASSWORD</code>.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          onSubmit(String(data.get("password") || ""));
        }}
      >
        <label className="field">
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        <button className="button" type="submit">
          Unlock
        </button>
      </form>
    </div>
  );
}
