// Builds the kit into the plugin (this repository's root): `kit/kit.js` (the components it imports, with Radix in them; React stays the
// page's), `kit/kit.d.ts`, and `kit/kit.css`, holding the utilities that plugin's files use. Run it after changing a
// component or a plugin's classes: `npm run build`. Each plugin's styles reach only its own `[data-ui="<plugin>"]`: two
// sheets over the same elements would override each other's classes by load order.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const here = new URL("./", import.meta.url);
/** The plugin by its scope's name: its folder, relative to the repository's root (the root itself). */
const PLUGINS = { spotify: "" };
const run = (bin, ...args) => execFileSync(`node_modules/.bin/${bin}`, args, { cwd: here, stdio: ["ignore", "ignore", "inherit"] });

run("dts-bundle-generator", "--no-check", "--project", "tsconfig.json", "--external-inlines", "class-variance-authority", "-o", "node_modules/.kit.d.ts", "src/index.ts");
/** Marks what a component's file makes as it loads (its variants, its context) as droppable: a plugin that doesn't use
 * the component gets none of it. */
const unused = {
	name: "unused",
	setup({ onLoad }) {
		onLoad({ filter: /src\/components\/ui\/.*\.tsx$/ }, ({ path }) => ({
			contents: readFileSync(path, "utf8").replace(/= (cva|React\.createContext)\b/g, "= /* @__PURE__ */ $1"),
			loader: "tsx",
		}));
	},
};
/** The names a plugin's own files import from its kit: only those are built in. */
function usedBy(folder) {
	const names = new Set();
	for (const file of readdirSync(folder)) {
		if (!/\.tsx?$/.test(file)) continue;
		for (const [, list] of readFileSync(new URL(file, folder), "utf8").matchAll(/import \{([^}]*)\} from "\.\/kit\/kit\.js"/g))
			for (const each of list.split(",")) if (each.trim() !== "" && !each.trim().startsWith("type ")) names.add(each.trim().split(" as ")[0]);
	}
	return [...names].sort();
}
for (const [name, at] of Object.entries(PLUGINS)) {
	const folder = `../${at}`;
	const out = new URL(`${folder}kit/`, here);
	mkdirSync(out, { recursive: true });
	const { metafile } = await build({
		absWorkingDir: new URL(here).pathname,
		stdin: { contents: `export { ${usedBy(new URL(folder, here)).join(", ")} } from "./src/index.ts";`, resolveDir: new URL(here).pathname },
		metafile: true,
		plugins: [unused],
		outfile: new URL("kit.js", out).pathname,
		bundle: true,
		format: "esm",
		target: "es2023",
		jsx: "automatic",
		minify: true,
		legalComments: "eof",
		external: ["react", "react-dom", "react/jsx-runtime"],
		define: { "process.env.NODE_ENV": '"production"', KIT_SCOPE: JSON.stringify(name) },
		logLevel: "warning",
	});
	writeFileSync(new URL("kit.d.ts", out), readFileSync(new URL("node_modules/.kit.d.ts", here)));
	// Only the components that made it into the bundle: the others' classes would go unused.
	const [{ inputs }] = Object.values(metafile.outputs);
	const sources = Object.entries(inputs)
		.filter(([file, { bytesInOutput }]) => file.startsWith("src/components/") && bytesInOutput > 100)
		.map(([file]) => `@source "./${file.slice(4)}";`)
		.join("\n");
	const input = new URL("src/.build.css", here);
	writeFileSync(input, `@import "./theme.css";\n${sources}\n@source "../${folder}*.tsx";\n`);
	run("tailwindcss", "-i", "src/.build.css", "-o", new URL("kit.css", out).pathname);
	rmSync(input);
	const css = readFileSync(new URL("kit.css", out), "utf8").replace(/:root,\s*:host/g, "[data-ui]").replaceAll("[data-ui]", `[data-ui="${name}"]`).replaceAll("kit-scope", name);
	writeFileSync(new URL("kit.css", out), css);
}
