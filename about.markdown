---
title: About
layout: page
permalink: /about/
---

More information about me is in <a href="https://robinchen121.github.io" target="_blank" rel="noopener">my personal
website</a>.


**Table of Contents**
- [Milestones](#milestones)
- [Textbook solver](#textbook-solver)
  - [Tableau implementation](#tableau-implementation)
- [Industrial solvers](#industrial-solvers)


# Milestones

Milestones for this online solver:

- 2025/04/03: set up all the inputs of the objective and constraints for a model, and
  use [Desmos](https://www.desmos.com/) to generate the 2D picture.
- 2025/04/06: add the graphic method.
- 2025/08/23: improve the theme toggle switching.
- 2025/08/25: develop the online tetris game with the help of [Cursor](https://cursor.com/home).
- 2025/08/31: add the function and button of standardizing the model.
- 2025/10/10: add the solve button in which the simplex algorithm is developed by C++.
- 2026/01/04: add a button and function to show detailed tableau in Simplex computation.
- 2026/03/16: update some functions so that they can track changes in the input values.
- 2026/03/19: polished the website's layout and styling.
- 2026/03/29: make the basic variables shown in the output tableau.
- 2026/04/02: provide 3 pivoting rules and define the CSS for the component Radio.
- 2026/04/24: provide some linear programming examples for users to select and define the CSS for Modal and Alert.
- 2026/04/25: revise the memory leakage issue when using WASM from C++.
- 2026/07/30: add a sidebar for switching between different solvers/modelling approaches in the future.
- 2026/12/04: add an AI-powered optimization modeling feature backed by Cloudflare Workers and the DeepSeek API (It seems to perform better than the Gemini Flash). It formulates and solves linear programming (LP), mixed-integer programming (MIP), and general optimization problems using the open-source HiGHS solver, a standard textbook simplex method, and an entry-level industrial solver.
- 2026/12/05: improve the 2D picture drawing with self-defined codes without using Desmos. The new drawing method is more flexible and can be used for other types of optimization problems in the future.
- 2026/12/08: add safety stock section and revise the sections of the EOQ and Newsvendor.

---

# Textbook solver

This is a linear programming solver based on classical methods in some text books (e.g., Bertsimas, D. and Tsitsiklis, J.N., 1997. Introduction to linear optimization. Belmont, MA: Athena scientific.), without the advanced optimization and acceleration techniques found in commercial/industrial solvers.

The standard form of a linear programming problem is shown below. Any linear program must first be converted into this form before applying the simplex algorithm:

$$
\begin{aligned}
\text{min}\quad &\mathbf{c'x}\\
\text{s.t.}\quad & \mathbf{Ax=b}\\
& \mathbf{x\ge 0.}
\end{aligned}
$$

## Tableau implementation
In textbooks, the simplex algorithm is usually in tableau implementation as the following structure.

| $-\mathbf{c'_B B^{-1}b}$ | $\mathbf{c'-c'_{B}B^{-1}A}$ |
| :---: | :---: |
| $\mathbf{B^{-1}b}$ | $\mathbf{B^{-1}A}$ |

or in more detail,

| $-\mathbf{c'_B x_B}$ |      $\bar c_1$      | $\dots$ |       $\bar c_n$       |
|:--------------------:|:--------------------:|:-------:|:----------------------:|
|      $x_{B(1)}$      |          \|          |         |           \|           |
|       $\vdots$       | $\mathbf{B^{-1}A_1}$ | $\dots$ |  $\mathbf{B^{-1}A_n}$  |
|      $x_{B(m)}$      |          \|          |         |           \|           |



The detailed steps are:

>1. Initialization
> - Begin with an initial tableau associated with a basis matrix $\mathbf{B}$.
> 
>2. Optimality Check & Pivot Column Selection
>- Examine the reduced costs ($\bar c_j=c_j-\mathbf{c_B' u}$, where $\mathbf{u} = \mathbf{B}^{-1}\mathbf{A}_j$  is the $j\text{th}$ column of the tableau) in Row 0 of the tableau: 
>    - Termination: If all reduced costs  are non-negative, the current solution $\mathbf{c_B B^{-1}b}$ is optimal and terminate the algorithm.
>    - Pivot column selection: Otherwise, select an entering column $j$ for which $\bar{c}_j < 0$ following a specific rule:
>      - Dantzig's rule (choose the column which has the most negative reduced cost)
>      - Bland's rule (choose the smallest index from those columns with negative reduced cost)
>      - Lexicographic rule (choose arbitrarily from those columns with negative reduced cost)
>      
> 3. Unboundedness Test
>    - Compute the pivot column vector $\mathbf{u} = \mathbf{B}^{-1}\mathbf{A}_j$ ($j\text{th}$ column of the tableau):
>      - Termination: If no component of $\mathbf{u}$ is positive ($\mathbf{u} \le 0$), the problem is unbounded (optimal cost is $-\infty$); terminate the algorithm.
> 
> 4. Pivot Row Selection
>- For each $i$ where $u_i > 0$, compute the ratio $x_{B(i)}/u_i$:
>   - Identify the row index $\ell$ following some rule:
>         - Dantzig'rule (choose the one that yields the minimum ratio)
>         - Bland's rule (choose the smallest index from those rows with tied minimum ratio)
>         - Lexicographic rule (for each row $i$ with $u_i>0$, divide it by $u_i$, choose the lexicographically smallest row)
>   - Column $\mathbf{A}_{B(\ell)}$ exits the basis, and column $\mathbf{A}_j$ enters the basis.
>   
> 5. Tableau Update (Pivoting)
>   - Perform elementary row operations to update the tableau: scale the $\ell\text{th}$ row (pivot row) so that the pivot element $u_\ell$ becomes $1$, and eliminate all other entries in the pivot column to $0$.

## Industrial solvers

The textbook tableau is useful for explaining simplex, but practical solvers typically use more general representations and numerical techniques. Details vary by solver and problem, but common differences include:

- **They usually do not store and update the full tableau.** Sparse constraint matrices are kept in a compact form, while the basis is represented by a factorization that can be updated and periodically recomputed. This saves memory and reduces unnecessary arithmetic for large, sparse models.
- **They preprocess the model.** Presolve can detect infeasibility or unboundedness, remove redundant constraints and fixed variables, and simplify coefficients before optimization. Scaling may also be applied to reduce numerical difficulties caused by coefficients with very different magnitudes.
- **They offer more than one algorithm.** In addition to primal simplex, solvers may use dual simplex or interior-point methods, and choose an approach based on the model and requested options. Simplex pricing and pivot choices are also more sophisticated than a single textbook rule.
- **They handle a broader model form.** Users can often provide variable bounds, free variables, and different constraint senses directly; the solver transforms these as needed instead of requiring the user to first write the entire model in equality standard form.
- **They account for finite-precision arithmetic.** Computations use tolerances rather than exact comparisons with zero. Solvers monitor numerical stability, may refactor the basis, and distinguish an approximate result from a proof of optimality, infeasibility, or unboundedness.
- **They can reuse previous work.** For a sequence of related models, a solver may warm-start from a prior basis or solution instead of solving each model from scratch.

These are implementation strategies, not changes to the underlying optimization problem. The textbook method remains valuable for understanding the logic of simplex; industrial solvers add machinery to make that logic efficient and reliable on larger, less tidy inputs.





<script src="https://giscus.app/client.js"
        data-repo="RobinChen121/solver"
        data-repo-id="R_kgDOOPOM7Q"
        data-category="General"
        data-category-id="DIC_kwDOOPOM7c4C5jLU"
        data-mapping="pathname"
        data-strict="0"
        data-reactions-enabled="1"
        data-emit-metadata="0"
        data-input-position="bottom"
        data-theme="preferred_color_scheme"
        data-lang="en"
        crossorigin="anonymous"
        async>
</script>