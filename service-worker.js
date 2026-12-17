/* aa34d232b00a5a2a155a0701e97aeb6623733f8ef53d713e1d4889c56d502be3 */
const CF_SHELL_BUILD={"buildId":"aa34d232b00a5a2a155a0701e97aeb6623733f8ef53d713e1d4889c56d502be3","workerRevision":"c1dcc5c96cc091c1fa22bf0549e0851ba686346797597090b11fc8f41e4654f8","basePath":"/","files":[{"path":"/assets/index-CmCjbl4k.css","sha256":"f2664702e37489f8a83c049840be8e31d1604da4c3c7aeb72eeab57e80541c5a"},{"path":"/assets/index-uXO7NOrz.js","sha256":"1fe5564536de4c8c6c59e0d1a204dcc4cab1bb2ba7b75e0e241ff8c03f709413"},{"path":"/icons/app-192.png","sha256":"c95ce64569cba8c75bee74eaaabbcadbd3a375ea73de27faba54d80436e04955"},{"path":"/icons/app-512.png","sha256":"787dd940acb442ac4a28fbbc5988e3e71ea47a1de8eef09ff082e9c429d57c3d"},{"path":"/icons/app-maskable-512.png","sha256":"605d3b4a91813f6a167dc18e1400058a2cb8e19d0d0a93fa413c44007fef6f92"},{"path":"/icons/app-touch-180.png","sha256":"1d2129e10e98b0fa05528ca6ac5da7b753cf1f5f9aaddf1f763e9aaa7d8fe238"},{"path":"/index.html","sha256":"a56fc29f99621ba41c0c3d570ba8a78af78e439855c2b2fe4ad647a2c0e07ff5"},{"path":"/manifest.webmanifest","sha256":"27e0807853bb2469fb5def8f8e7fe636c39c8a7d0542151d51f6210ee918c754"}]};
(function() {
	// offline/worker-source.ts
	const SHELL_SCHEMA = "cf-v2-pixel-shell/v1";
	/** A build's cache is this and its identity. The pack cache, `cf-v2-pixel-packs`, does not begin with it. */
	const BUILD_CACHE_PREFIX = "cf-v2-pixel-build-";
	const CONTROL_CACHE = "cf-v2-pixel-shell-control";
	const STATE_PATH = "__cf_shell_control__/state";
	const CLIENT_PIN_PREFIX = "__cf_shell_control__/client/";
	const COMPLETE_PREFIX = "__cf_shell_complete__/";
	const HEX64 = /^[a-f0-9]{64}$/;
	/** The text a build's identity is the SHA-256 of. */
	function buildIdentityText(files, workerRevision) {
		const sorted = [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
		return `${SHELL_SCHEMA}\nworker\t${workerRevision}\n${sorted.map((file) => `${file.path}\t${file.sha256}\n`).join("")}`;
	}
	const refuse = (status, reason) => new Response(reason, { status });
	const json = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
	const cacheName = (buildId) => BUILD_CACHE_PREFIX + buildId;
	const validClientId = (value) => typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
	function createShellWorker(build, ports) {
		const { caches, clients } = ports;
		const indexPath = `${build.basePath}index.html`;
		const absolute = (path) => new URL(path, ports.origin).href;
		const inScope = (path) => new URL(path, ports.scope).href;
		const markerUrl = (buildId) => inScope(COMPLETE_PREFIX + buildId);
		const pinUrl = (clientId) => inScope(CLIENT_PIN_PREFIX + encodeURIComponent(clientId));
		const sha256 = async (bytes) => {
			const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : new Uint8Array(bytes);
			return [...new Uint8Array(await ports.digest(data))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
		};
		const validFile = (file) => {
			const row = file;
			return !!row && typeof row.path === "string" && row.path.startsWith(build.basePath) && !/[\t\n]/.test(row.path) && typeof row.sha256 === "string" && HEX64.test(row.sha256);
		};
		/** The marker of a build's cache, when it is whole and names what its identity says. */
		const readMarker = async (cache, buildId) => {
			const response = await cache.match(markerUrl(buildId));
			if (!response) return null;
			let marker;
			try {
				marker = await response.json();
			} catch {
				return null;
			}
			if (!marker || marker.schema !== "cf-v2-pixel-shell/v1" || marker.buildId !== buildId || typeof marker.workerRevision !== "string" || !HEX64.test(marker.workerRevision) || marker.basePath !== build.basePath || !Array.isArray(marker.files)) return null;
			const paths = /* @__PURE__ */ new Set();
			for (const file of marker.files) {
				if (!validFile(file) || paths.has(file.path)) return null;
				paths.add(file.path);
			}
			if (!paths.has(indexPath)) return null;
			if (await sha256(buildIdentityText(marker.files, marker.workerRevision)) !== buildId) return null;
			return marker;
		};
		/** True when the build's cache holds its marker and every file, each still matching its hash. */
		const complete = async (buildId) => {
			if (!HEX64.test(buildId)) return false;
			const cache = await caches.open(cacheName(buildId));
			const marker = await readMarker(cache, buildId);
			if (!marker) return false;
			for (const file of marker.files) {
				const response = await cache.match(absolute(file.path));
				if (!response || !response.ok || await sha256(await response.arrayBuffer()) !== file.sha256) return false;
			}
			return true;
		};
		const validState = (value) => !!value && value.schema === "cf-v2-pixel-shell/v1" && typeof value.activeBuildId === "string" && HEX64.test(value.activeBuildId) && (value.priorBuildId === null || typeof value.priorBuildId === "string" && HEX64.test(value.priorBuildId) && value.priorBuildId !== value.activeBuildId);
		const readState = async () => {
			const response = await (await caches.open(CONTROL_CACHE)).match(inScope(STATE_PATH));
			if (!response) return null;
			try {
				const value = await response.json();
				return validState(value) ? value : null;
			} catch {
				return null;
			}
		};
		const writeState = async (activeBuildId, priorBuildId) => {
			const value = {
				schema: SHELL_SCHEMA,
				activeBuildId,
				priorBuildId
			};
			if (!validState(value)) throw new Error("Refusing an invalid shell control state");
			await (await caches.open(CONTROL_CACHE)).put(inScope(STATE_PATH), json(value));
			return value;
		};
		const readPin = async (clientId) => {
			if (!validClientId(clientId)) return null;
			const response = await (await caches.open(CONTROL_CACHE)).match(pinUrl(clientId));
			if (!response) return null;
			try {
				const value = await response.json();
				return value && value.schema === "cf-v2-pixel-shell/v1" && value.clientId === clientId && typeof value.buildId === "string" && HEX64.test(value.buildId) ? value.buildId : null;
			} catch {
				return null;
			}
		};
		const writePin = async (clientId, buildId) => {
			await (await caches.open(CONTROL_CACHE)).put(pinUrl(clientId), json({
				schema: SHELL_SCHEMA,
				clientId,
				buildId
			}));
		};
		/** Pins a page while answering it. A pin that cannot be written is gone without: the page is still answered. */
		const pinIfPossible = async (clientId, buildId) => {
			if (!validClientId(clientId)) return;
			try {
				await writePin(clientId, buildId);
			} catch {}
		};
		/** Pins every open page that has no pin to the active build, and forgets the pins of pages that are gone.
		*  False when an open page runs a build that would not be kept: neither the active nor the prior one, or,
		*  when `activeOnly`, any build but the active one. */
		const keepLiveClientBuilds = async (state, activeOnly) => {
			const cache = await caches.open(CONTROL_CACHE);
			const live = /* @__PURE__ */ new Set();
			let safe = true;
			const retain = async (client) => {
				if (!validClientId(client.id)) {
					safe = false;
					return;
				}
				live.add(client.id);
				const pinned = await readPin(client.id);
				const buildId = pinned ?? state.activeBuildId;
				if (pinned === null) await writePin(client.id, buildId);
				if (buildId !== state.activeBuildId && buildId !== state.priorBuildId || activeOnly && buildId !== state.activeBuildId) safe = false;
			};
			for (const client of await clients.matchAll({
				type: "all",
				includeUncontrolled: true
			})) await retain(client);
			const prefix = new URL(CLIENT_PIN_PREFIX, ports.scope).pathname;
			for (const request of await cache.keys()) {
				const url = new URL(request.url);
				if (url.origin !== ports.origin || !url.pathname.startsWith(prefix)) continue;
				let clientId = "";
				try {
					clientId = decodeURIComponent(url.pathname.slice(prefix.length));
				} catch {
					clientId = "";
				}
				if (!validClientId(clientId)) {
					await cache.delete(request.url);
					continue;
				}
				if (live.has(clientId)) continue;
				const client = await clients.get(clientId);
				if (client) await retain(client);
				else await cache.delete(request.url);
			}
			return safe;
		};
		/** Removes every build cache but those named. Only names with the build prefix are ever removed. */
		const pruneBuildCaches = async (keep) => {
			for (const name of await caches.keys()) if (name.startsWith("cf-v2-pixel-build-") && !keep.has(name)) await caches.delete(name);
		};
		const broadcast = async (message) => {
			for (const client of await clients.matchAll({
				type: "window",
				includeUncontrolled: true
			})) client.postMessage(message);
		};
		const status = (state, phase) => ({
			type: "CF_PWA_STATUS",
			schema: SHELL_SCHEMA,
			workerBuildId: build.buildId,
			activeBuildId: state?.activeBuildId ?? null,
			priorBuildId: state?.priorBuildId ?? null,
			phase
		});
		return {
			async install() {
				try {
					const state = await readState();
					if (state) await keepLiveClientBuilds(state, false);
				} catch {}
				if (await complete(build.buildId)) return;
				const name = cacheName(build.buildId);
				await caches.delete(name);
				const cache = await caches.open(name);
				try {
					for (const file of build.files) {
						const url = absolute(file.path);
						const response = await ports.fetchFresh(url);
						if (!response.ok || response.redirected) throw new Error(`Shell file was not answered: ${file.path}`);
						if (await sha256(await response.clone().arrayBuffer()) !== file.sha256) throw new Error(`Shell file does not match its hash: ${file.path}`);
						await cache.put(url, response);
					}
					const marker = {
						schema: SHELL_SCHEMA,
						...build
					};
					await cache.put(markerUrl(build.buildId), json(marker));
				} catch (error) {
					await caches.delete(name);
					throw error;
				}
			},
			async activate() {
				if (!await complete(build.buildId)) throw new Error("Refusing to activate an incomplete shell build");
				const previous = await readState();
				if (previous && !await keepLiveClientBuilds(previous, true)) throw new Error("Refusing to remove a build still owned by an open page");
				const prior = previous && previous.activeBuildId !== build.buildId && await complete(previous.activeBuildId) ? previous.activeBuildId : null;
				const state = await writeState(build.buildId, prior);
				await pruneBuildCaches(/* @__PURE__ */ new Set([cacheName(build.buildId), ...prior ? [cacheName(prior)] : []]));
				if (!previous) {
					if (!await keepLiveClientBuilds(state, false)) throw new Error("Refusing invalid first-install page ownership");
					await clients.claim();
					if (!await keepLiveClientBuilds(state, false)) throw new Error("Refusing invalid page ownership after the claim");
				}
				await broadcast(status(state, "active"));
			},
			async message(data, source) {
				const message = data;
				if (!message || typeof message.type !== "string") return;
				if (message.type === "CF_PWA_GET_STATUS") {
					source?.postMessage(status(await readState(), message.target === "waiting" ? "waiting" : "active"));
					return;
				}
				if (message.type === "CF_PWA_ACTIVATE" && message.buildId === build.buildId) {
					const state = await readState();
					const result = {
						type: "CF_PWA_ACTIVATE_RESULT",
						schema: SHELL_SCHEMA,
						buildId: build.buildId
					};
					if (state && !await keepLiveClientBuilds(state, true)) {
						source?.postMessage({
							...result,
							ok: false,
							reason: "prior-build-in-use"
						});
						return;
					}
					source?.postMessage({
						...result,
						ok: true
					});
					await ports.skipWaiting();
					return;
				}
				if (message.type === "CF_PWA_ROLLBACK") {
					const state = await readState();
					const refused = (reason) => {
						source?.postMessage({
							type: "CF_PWA_ROLLBACK_RESULT",
							schema: SHELL_SCHEMA,
							ok: false,
							reason
						});
					};
					if (!state || !state.priorBuildId || !await complete(state.activeBuildId) || !await complete(state.priorBuildId)) {
						refused("no-complete-prior-build");
						return;
					}
					if (!await keepLiveClientBuilds(state, false)) {
						refused("client-build-ownership-invalid");
						return;
					}
					const next = await writeState(state.priorBuildId, state.activeBuildId);
					await pruneBuildCaches(/* @__PURE__ */ new Set([cacheName(next.activeBuildId), cacheName(state.activeBuildId)]));
					const result = {
						type: "CF_PWA_ROLLBACK_RESULT",
						schema: SHELL_SCHEMA,
						ok: true,
						activeBuildId: next.activeBuildId,
						priorBuildId: next.priorBuildId
					};
					source?.postMessage(result);
					await broadcast(result);
				}
			},
			owns(request) {
				const url = new URL(request.url);
				return !(request.method === "GET" && url.origin === ports.origin && url.pathname.startsWith(build.basePath + "art-packs/"));
			},
			async respond(request) {
				const url = new URL(request.url);
				if (request.method !== "GET") return refuse(405, "Celestial Frontier is local-first; this build has no network write route.");
				if (url.origin !== ports.origin) return refuse(403, "External resources are not part of this Celestial Frontier build.");
				const state = await readState();
				if (!state) return refuse(503, "No complete Celestial Frontier build is active.");
				const pinned = request.navigation ? null : await readPin(request.clientId);
				if (pinned !== null && pinned !== state.activeBuildId && pinned !== state.priorBuildId) return refuse(503, "This page no longer owns a retained Celestial Frontier build.");
				const selected = pinned ?? state.activeBuildId;
				const cache = await caches.open(cacheName(selected));
				const marker = await readMarker(cache, selected);
				if (!marker) return refuse(503, "The selected Celestial Frontier build is incomplete.");
				const listed = (path) => marker.files.some((file) => file.path === path);
				const path = request.navigation && !(listed(url.pathname) && url.pathname.endsWith(".html")) ? indexPath : url.pathname;
				if (!listed(path)) return refuse(503, "Resource is not part of the selected Celestial Frontier build.");
				const response = await cache.match(absolute(path));
				if (!response) return refuse(503, "A required Celestial Frontier build resource is missing.");
				if (request.navigation) await pinIfPossible(validClientId(request.resultingClientId) ? request.resultingClientId : request.clientId, selected);
				else if (pinned === null) await pinIfPossible(request.clientId, selected);
				return response;
			}
		};
	}
	// offline/worker.ts
	const scope = self;
	const worker = createShellWorker(CF_SHELL_BUILD, {
		caches: scope.caches,
		clients: scope.clients,
		fetchFresh: (url) => fetch(new Request(url, {
			cache: "reload",
			credentials: "same-origin",
			redirect: "error"
		})),
		digest: (bytes) => crypto.subtle.digest("SHA-256", bytes),
		origin: scope.location.origin,
		scope: scope.registration.scope,
		skipWaiting: () => scope.skipWaiting()
	});
	scope.addEventListener("install", (event) => {
		event.waitUntil(worker.install());
	});
	scope.addEventListener("activate", (event) => {
		event.waitUntil(worker.activate());
	});
	scope.addEventListener("message", (event) => {
		event.waitUntil(worker.message(event.data, event.source));
	});
	scope.addEventListener("fetch", (event) => {
		const { request } = event;
		const facts = {
			url: request.url,
			method: request.method,
			navigation: request.mode === "navigate" || request.destination === "document",
			clientId: event.clientId,
			resultingClientId: event.resultingClientId
		};
		if (worker.owns(facts)) event.respondWith(worker.respond(facts));
	});
})();
