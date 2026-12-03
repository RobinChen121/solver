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

For local development, use Node.js 22 or later. Set the OpenAI API key in the API process's environment and run the API and Jekyll in separate terminals. For example, in PowerShell:

```powershell
$env:OPENAI_API_KEY = '<your key>'
node server/ai-modeling.mjs
```

```powershell
bundle exec jekyll serve
```

Open http://localhost:4000/solver/ai-modeling/. The development page uses http://localhost:8787/api/ai-modeling.

For production, run the Node API on a host that supports server processes, with OPENAI_API_KEY, MODELING_ORIGIN (the site's full origin, for example https://robinchen121.github.io), and optionally PORT and OPENAI_MODEL configured in its environment. The production page defaults to /api/ai-modeling on the same origin. When hosting the site on GitHub Pages, set ai_modeling_endpoint in _config.yml to the full HTTPS URL of the deployed API, including /api/ai-modeling. Apply rate limits at the public API gateway to control usage costs.
