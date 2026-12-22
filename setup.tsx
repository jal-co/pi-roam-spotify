// Connecting Spotify: the person's own app (made at Spotify's dashboard, its Client ID kept in Pi's vault), then the
// sign-in through Auth's form. Spotify lets an app in its Personal tier serve its owner and five people they add, and
// the owner needs Premium; Pi's address must be among the app's redirect URIs.

import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { type ReactNode, useMemo, useState } from "react";
import { type Account, FLOW, SIGN_IN_TARGET } from "./contract.ts";
import {
	Button,
	CheckIcon,
	CopyIcon,
	ErrorLine,
	ExternalLinkIcon,
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
	KeyRoundIcon,
} from "./kit/kit.js";
import { type Manage, type PlayerHeld, redirectUri } from "./use-player.ts";

const DASHBOARD = "https://developer.spotify.com/dashboard";

/** A numbered step: its number, its title, what to do. */
function Step({ n, title, children }: { readonly n: number; readonly title: string; readonly children?: ReactNode }) {
	return (
		<li className="flex gap-3">
			<span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs tabular-nums text-muted-foreground">
				{n}
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
				<p className="font-medium">{title}</p>
				{children}
			</div>
		</li>
	);
}

/** A value to copy as it is: the redirect URI. */
export function Copyable({ value, label }: { readonly value: string; readonly label: string }) {
	const [copied, setCopied] = useState(false);
	const copy = () =>
		void navigator.clipboard.writeText(value).then(() => {
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		});
	return (
		<InputGroup>
			<InputGroupInput
				readOnly
				aria-label={label}
				value={value}
				className="font-mono text-xs"
				onFocus={(e) => e.currentTarget.select()}
			/>
			<InputGroupAddon align="inline-end">
				<InputGroupButton
					aria-label={copied ? "Copied" : `Copy the ${label.toLowerCase()}`}
					size="icon-xs"
					onClick={copy}
				>
					{copied ? <CheckIcon /> : <CopyIcon />}
				</InputGroupButton>
			</InputGroupAddon>
		</InputGroup>
	);
}

/** The steps to make the app and keep its Client ID; only who may manage the player keeps one. */
export function Setup({ held, account }: { readonly held: PlayerHeld; readonly account: Account }) {
	const manage = held.can.manage;
	const action = useAction(held);
	const [clientId, setClientId] = useState("");
	const redirect = redirectUri(account.callbackPath);
	if (manage === undefined) {
		return (
			<Card title="Spotify isn't connected yet">Ask the person who runs this Pi to connect their Spotify app.</Card>
		);
	}
	const save = () => void action.run((ctx) => manage.setClient({ clientId: clientId.trim() }, ctx));
	return (
		<Card title="Connect Spotify">
			<p className="text-muted-foreground">
				Pi talks to Spotify through an app of your own, so your sign-in and its limits are yours alone. It takes a
				minute.
			</p>
			<ol className="flex flex-col gap-5">
				<Step n={1} title="Make an app on Spotify's developer dashboard">
					<p className="text-muted-foreground">
						Sign in, press <span className="text-foreground">Create app</span>, give it any name and description,
						and tick <span className="text-foreground">Web API</span>.
					</p>
					<div>
						<Button asChild variant="outline">
							<a href={DASHBOARD} rel="noreferrer" target="_blank">
								Open the dashboard
								<ExternalLinkIcon data-icon="inline-end" />
							</a>
						</Button>
					</div>
				</Step>
				<Step n={2} title="Add this Redirect URI to the app">
					<Copyable label="Redirect URI" value={redirect} />
					<p className="text-xs text-muted-foreground">
						Spotify sends your browser back here after you sign in. Opening Pi at another address too? Add that
						one as well.
					</p>
				</Step>
				<Step n={3} title="Paste the app's Client ID">
					<form
						className="flex flex-col gap-2 sm:flex-row"
						onSubmit={(event) => {
							event.preventDefault();
							save();
						}}
					>
						<InputGroup className="sm:flex-1">
							<InputGroupAddon>
								<KeyRoundIcon />
							</InputGroupAddon>
							<InputGroupInput
								aria-label="Client ID"
								autoComplete="off"
								className="font-mono text-base sm:text-sm"
								placeholder="32 letters and digits"
								spellCheck={false}
								value={clientId}
								onChange={(event) => setClientId(event.currentTarget.value)}
							/>
						</InputGroup>
						<Button disabled={action.pending || clientId.trim() === ""} type="submit">
							Save
						</Button>
					</form>
					<p className="text-xs text-muted-foreground">
						It is under the app's name in Basic Information. Pi keeps it in its vault, encrypted.
					</p>
					<ErrorLine text={action.error} />
				</Step>
			</ol>
			<p className="text-xs text-muted-foreground">
				A new app serves you and up to five people you add under User Management, and its owner needs Spotify
				Premium.
			</p>
		</Card>
	);
}

/** The sign-in with the kept app, through Auth's form; a way back to another app. */
export function SignIn({
	held,
	thing,
	account,
	again,
}: {
	readonly held: PlayerHeld;
	readonly thing: ThingId;
	readonly account: Account;
	readonly again?: boolean;
}) {
	const manage = held.can.manage;
	const action = useAction(held);
	if (manage === undefined) {
		return <Card title="Spotify isn't signed in">Ask the person who runs this Pi to sign in to Spotify.</Card>;
	}
	return (
		<Card title={again ? "Sign in to Spotify again" : "Sign in to Spotify"}>
			{account.problem !== "" && <p className="text-muted-foreground">{account.problem}</p>}
			<SignInPress
				manage={manage}
				thing={thing}
				label={again ? "Sign in again" : "Sign in"}
				onDone={(attempt, ctx) => manage.signIn({ attempt }, ctx)}
			/>
			<div className="flex flex-col gap-2">
				<p className="text-xs text-muted-foreground">
					Spotify comes back to this address; it must be among your app's Redirect URIs:
				</p>
				<Copyable label="Redirect URI" value={redirectUri(account.callbackPath)} />
			</div>
			<div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
				<span>App ending in {account.clientHint}</span>
				<Button
					disabled={action.pending}
					size="xs"
					variant="ghost"
					onClick={() => void action.run((ctx) => manage.forgetClient(ctx))}
				>
					Use another app
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</Card>
	);
}

/** Auth's sign-in form, through the player (its Manage), as a guest in the kit's styles. */
function SignInPress({
	manage,
	thing,
	label,
	onDone,
}: {
	readonly manage: Manage;
	readonly thing: ThingId;
	readonly label: string;
	readonly onDone: (attempt: Parameters<Manage["signIn"]>[0]["attempt"], ctx: Context) => Promise<unknown>;
}) {
	const action = useAction();
	const forThing = useMemo(
		() => ({
			thing,
			target: SIGN_IN_TARGET,
			start: (method: string, ctx: Context) => manage.startSignIn({ method }, ctx),
		}),
		[manage, thing],
	);
	return (
		<div data-guest-of="spotify" className="flex flex-col gap-2">
			<SignInForm
				flow={FLOW}
				forThing={forThing}
				label={label}
				name="Spotify"
				onDone={(attempt) => void action.run((ctx) => onDone(attempt, ctx))}
			/>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** A panel with a title. */
export function Card({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className="mx-auto flex w-full max-w-xl flex-col gap-4 rounded-xl border border-border p-5 sm:p-6">
			<h2 className="text-base font-semibold">{title}</h2>
			{children}
		</section>
	);
}
