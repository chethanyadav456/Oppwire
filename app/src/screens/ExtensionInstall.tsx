import { openOriginal } from '../app/actions';
import { Button } from '../ui';

export const EXTENSION_ZIP = 'https://github.com/chethanyadav456/Oppwire/releases/latest/download/oppwire-extension.zip';
export const CHROME_STORE = 'https://chromewebstore.google.com/detail/oppwire/foanlkecblbgdabeegkhljbbfmlbninf';

export function ExtensionInstall() {
  return (
    <div className="stack stack--md">
      <div className="rowflex"><Button size="sm" icon="external-link" onClick={() => void openOriginal(CHROME_STORE)}>Install from Chrome Web Store</Button></div>
      <details className="body-sm">
        <summary>Install manually instead</summary>
        <div className="stack stack--md details__body">
          <ol className="body-sm">
            <li>Download the extension and unzip it to a folder you will keep.</li>
            <li>Open <span className="mono">{'chrome://extensions'}</span> and turn on Developer mode.</li>
            <li>Click Load unpacked and choose the unzipped folder.</li>
          </ol>
          <div className="rowflex"><Button variant="secondary" size="sm" onClick={() => void openOriginal(EXTENSION_ZIP)}>Download extension zip</Button></div>
        </div>
      </details>
    </div>
  );
}
