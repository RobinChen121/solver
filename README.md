An online solver including Simplex and graphic method to solve some simple linear programming problems.

- The backend is implemented in C++, and the frontend in JavaScript.
- Maybe helpful for teaching.

## Graphic method
![](images/image1.png)


## Standardize the model
![](images/image2.png)

## Solve the model by Simplex and show each tableau
![](images/image3.png)



## AI Modeling

Open **AI Modeling** in the sidebar to describe an optimization problem and refine the model in conversation. The assistant returns the decision variables, objective, constraints, variable domains, and any assumptions. The page sends recent conversation turns to the AI service.

The site calls a Cloudflare Worker, which forwards the conversation to OpenRouter’s free model router (`openrouter/free`). Replies use the language of the problem statement. The OpenRouter key stays in the Worker, and free-model requests share the key’s quota.

### Local development

Create `server/.dev.vars` with `OPENROUTER_API_KEY=<your OpenRouter key>`. From the repository root, start the Worker and Jekyll in separate terminals:

```sh
npx wrangler dev --config server/wrangler.toml --ip localhost --port 8787 --var MODELING_ORIGIN:http://localhost:4000
```

```sh
bundle exec jekyll serve
```

Open http://localhost:4000/online-solver/ai-modeling/. Use `localhost` for the Jekyll page so its origin matches the Worker’s local configuration.

### Deploy with GitHub Pages

1. Sign in to Cloudflare with `npx wrangler login`.
2. Deploy the Worker with `npx wrangler deploy --config server/wrangler.toml`.
3. Add the key with `npx wrangler secret put OPENROUTER_API_KEY --config server/wrangler.toml`.
4. Set `ai_modeling_endpoint` in `_config.yml` to the Worker’s full HTTPS URL, including `/api/ai-modeling`, then rebuild GitHub Pages.
5. If the site moves to another domain, set `MODELING_ORIGIN` in `server/wrangler.toml` to the HTTPS origin without a path or trailing slash and redeploy the Worker.

The Worker allows cross-origin browser requests from the configured site. For a public deployment, apply rate limiting or access controls at Cloudflare to protect the shared OpenRouter quota from direct requests.
