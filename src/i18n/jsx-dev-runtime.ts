import * as dev from "react/jsx-dev-runtime";
import { translating } from ".";
import { translateProps } from "./children";

export const Fragment = dev.Fragment;

type Dev = (type: unknown, props: never, ...rest: unknown[]) => unknown;
const reactDev = (dev as unknown as { jsxDEV: Dev }).jsxDEV;

export const jsxDEV: Dev = (type, props, ...rest) => reactDev(type, (translating() ? translateProps(type, props) : props) as never, ...rest);
