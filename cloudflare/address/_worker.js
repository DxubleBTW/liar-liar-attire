/** The public address, https://liar-liar-attire.pages.dev. It hands every page to the site itself, the Worker in cloudflare/worker.ts. */
const door = {
	fetch: (request, env) => env.SITE.fetch(request),
};
export default door;
