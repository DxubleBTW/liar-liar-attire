/** The public address, https://liar-liar-attire.pages.dev. It hands every page to the site itself, the Worker in cloudflare/worker.ts. */
const door = {
	async fetch(request, env) {
		if (request.method !== "GET") return env.SITE.fetch(request);
		const answer = await env.SITE.fetch(request.clone()).catch(() => null);
		// 520 to 530 come from Cloudflare when the site did not answer, for example while a new version starts.
		if (answer && answer.status < 520) return answer;
		await new Promise((done) => setTimeout(done, 400));
		return env.SITE.fetch(request);
	},
};
export default door;
