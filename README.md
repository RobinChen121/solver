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

The site calls a Cloudflare Worker, which forwards the conversation to the DeepSeek Chat Completions API using `deepseek-flash` in JSON mode. Replies use the language of the problem statement. The DeepSeek API key stays in the Worker.

For complete numeric linear or mixed-integer linear models, the page can convert the final aligned LaTeX formulation to CPLEX LP. It uses the Worker-provided LP when the displayed notation cannot be converted. Click **Solve with HiGHS** under the reply to run the LP in a browser worker and see its status, objective value, and decision variable values. The browser downloads the pinned HiGHS JavaScript and WebAssembly runtime on demand.

For compatible continuous LPs, **Solve with Zhen's Simplex1** runs the same bundled `simplex.wasm` as the standalone solver page. **Solve by Zhen's Simplex2** passes the LP text directly to the bundled `simplex_industry.js` and `simplex_industry.wasm`. Models with integer or binary variables can use HiGHS.

For supported LPs with exactly two variables, **Draw 2D Graph** opens the interactive plot in AI Modeling or Manual Modelling. It shows the constraint boundaries, feasible region, and a movable objective line. For integer or binary models, the graph shows the continuous relaxation.

To add another solver, register an adapter in `assets/ai-solvers.js` with a name, an input format, and a `solve(model)` function. The current input is `{ format: 'cplex-lp', data: lpText }`. An optional `prepare(model)` function can translate the input or return `null` to hide the solver for unsupported models. Return `{ status, objective, variables }`, where `variables` is an array of name-value pairs. Omit objective and variable values when no valid solution is available.

### Local development

Set `DEEPSEEK_API_KEY=<your DeepSeek API key>` in `server/.dev.vars`. From the repository root, start the Worker and Jekyll in separate terminals:

```sh
npx wrangler dev --config server/wrangler.toml --ip localhost --port 8787 --var MODELING_ORIGIN:http://localhost:4000
```

```sh
bundle exec jekyll serve
```

Open http://localhost:4000/solver/ for AI Modeling. Use `localhost` for the Jekyll page so its origin matches the Worker’s local configuration. The standalone solver is available through **Manual modelling** in the sidebar.

### Deploy with GitHub Pages

1. Sign in to Cloudflare with `npx wrangler login`.
2. Deploy the Worker with `npx wrangler deploy --config server/wrangler.toml`.
3. Add the key with `npx wrangler secret put DEEPSEEK_API_KEY --config server/wrangler.toml`.
4. Set `ai_modeling_endpoint` in `_config.yml` to the Worker’s full HTTPS URL, including `/api/ai-modeling`, then rebuild GitHub Pages.
5. If the site moves to another domain, set `MODELING_ORIGIN` in `server/wrangler.toml` to the HTTPS origin without a path or trailing slash and redeploy the Worker.

The Worker allows cross-origin browser requests from the configured site. For a public deployment, apply rate limiting or access controls at Cloudflare to protect the shared DeepSeek API quota from direct requests.
