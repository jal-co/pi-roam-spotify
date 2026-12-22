// The player on the server: the app's Client ID kept in the vault (shown only by its last four characters), the
// sign-in's status, and who may change them.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { PlayerKind, SIDEBAR } from "../contract.ts";
import { spotifyPlugin } from "../plugin.ts";
import spotifyServer, { migrate } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const ID = "0123456789abcdef0123456789abcdef";

/** Pi's vault, in memory: what each thing keeps, by token. The tests read it to see nothing is left behind. */
const vault = new Map<string, Uint8Array>();
const SECRETS = {
	name: "pi.secrets",
	facet: defineFacet((host) => {
		host.serve(Secrets, () => ({
			put: async ({ thing, value }) => {
				const token = `${thing}:${vault.size + 1}:${Math.random()}`;
				vault.set(token, Uint8Array.from(value));
				return token;
			},
			get: async ({ token }) => {
				const value = vault.get(token);
				if (value === undefined) throw new Error("gone");
				return Uint8Array.from(value);
			},
			replace: async ({ token, value }) => {
				vault.set(token, Uint8Array.from(value));
				return null;
			},
			remove: async ({ token }) => {
				vault.delete(token);
				return null;
			},
			keepOnly: async () => null,
			seal: async () => {
				throw new Error("not in these tests");
			},
			unseal: async () => {
				throw new Error("not in these tests");
			},
			stageRecoveryKey: async () => null,
			unstageRecoveryKey: async () => null,
		}));
	}),
};

let k: KindServer<typeof PlayerKind>;
beforeEach(async () => {
	vault.clear();
	k = await kindServer({ name: spotifyPlugin.name, root: ROOT, server: spotifyServer }, PlayerKind, context, [
		SECRETS,
	]);
});
afterEach(() => k.close());

it("keeps the Client ID, shows only its end, and forgets it", async () => {
	const ann = await k.person("Ann");
	const player = await k.thingIn(k.pi);
	await k.role(k.pi, player, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, player, async (ref, ctx) => {
		await until(ref.account!, (account) => account.status === "noClient", within("no app yet", ctx));
		await assert.rejects(ref.setClient!({ clientId: "nope" }, ctx), /Client ID/);
		await ref.setClient!({ clientId: ID }, ctx);
		const account = await until(ref.account!, (now) => now.status === "signedOut", within("the app kept", ctx));
		assert.equal(account.clientHint, "cdef");
		assert.ok(!JSON.stringify(account).includes(ID));
		const before = await until(ref.account!, () => true, within("the account", ctx));
		assert.deepEqual([before.sidebar.mini, before.sidebar.row], [true, false]);
		await ref.setSidebar!({ row: true, cover: false }, ctx);
		await until(
			ref.account!,
			(now) => now.sidebar.row && !now.sidebar.cover && now.sidebar.mini,
			within("the row on", ctx),
		);
		// Neither the row nor the mini player would leave no way in: the row shows.
		await ref.setSidebar!({ row: false, mini: false }, ctx);
		await until(ref.account!, (now) => now.sidebar.row && !now.sidebar.mini, within("the row back", ctx));
		assert.equal(vault.size, 1);
		await ref.forgetClient!(ctx);
		await until(ref.account!, (now) => now.status === "noClient" && now.clientHint === "", within("forgotten", ctx));
		assert.equal(vault.size, 0);
	});
});

it("lets a Viewer see the sign-in, not change it or what plays", async () => {
	const bo = await k.person("Bo");
	const player = await k.thingIn(k.pi);
	await k.role(k.pi, player, { kind: "person", person: bo.person }, "viewer");
	await k.holding(bo, k.pi, player, async (ref, ctx) => {
		await until(ref.account!, () => true, within("the account", ctx));
		assert.equal(ref.setClient, undefined);
		assert.equal(ref.pause, undefined);
		assert.notEqual(ref.now, undefined);
	});
});

it("reads an older sidebar choice into the new settings", () => {
	assert.deepEqual(migrate({ miniPlayer: true, miniOnly: false }).sidebar, { ...SIDEBAR, mini: true, row: true });
	assert.deepEqual(migrate({ miniPlayer: false }).sidebar, { ...SIDEBAR, mini: false, row: true });
	assert.deepEqual(migrate({}).sidebar, SIDEBAR);
});

it("asks for a sign-in before reading what plays", async () => {
	const ann = await k.person("Ann");
	const player = await k.thingIn(k.pi);
	await k.role(k.pi, player, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, player, async (ref, ctx) => {
		await ref.setClient!({ clientId: ID }, ctx);
		await assert.rejects(ref.now!({}, ctx), /Sign in to Spotify first/);
	});
});
