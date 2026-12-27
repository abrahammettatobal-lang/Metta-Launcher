import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from "react/jsx-runtime";
import { translating } from ".";
import { translateProps } from "./children";

export { Fragment };

type Args = Parameters<typeof reactJsx>;

/** El compilador llama aquí en vez de a React (ver vite.config.ts). */
export const jsx = (type: Args[0], props: never, key?: Args[2]) => reactJsx(type, translating() ? translateProps(type, props) : props, key);
export const jsxs = (type: Args[0], props: never, key?: Args[2]) => reactJsxs(type, translating() ? translateProps(type, props) : props, key);
