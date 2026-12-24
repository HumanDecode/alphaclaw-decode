import {Demo} from "../assignment-ui.js";
import {enabled} from "../assignment-demo.mjs";
import { h } from "preact";
import htm from "htm";
import { Models } from "../models-tab/index.js";

const html = htm.bind(h);

export const ModelsRoute = ({ onRestartRequired = () => {} }) => enabled()?h(Demo):html`
  <${Models} onRestartRequired=${onRestartRequired} />
`;
