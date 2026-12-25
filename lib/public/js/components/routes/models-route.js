import { h } from "preact";
import htm from "htm";
import { Models } from "../models-tab/index.js";
import { ProviderAccounts } from "../assignment-ui.js";
import { enabled } from "../assignment-demo.mjs";

const html = htm.bind(h);

export const ModelsRoute = ({ onRestartRequired = () => {} }) => html`
  <${Models}
    onRestartRequired=${onRestartRequired}
    accountsMode=${enabled()}
    extraSection=${enabled() ? h(ProviderAccounts) : null}
  />
`;
