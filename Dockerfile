# Dev and CI image only; the deployable is static files on GitHub Pages.
# The Playwright tag must match @playwright/test in package.json.
FROM mcr.microsoft.com/playwright:v1.66.1-noble

# Dependencies install at / so they resolve from the source mounted at /app
# (Node and tsc walk up to /node_modules) without a host node_modules shadowing them.
WORKDIR /
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
ENV PATH=/node_modules/.bin:$PATH

WORKDIR /app
COPY . .
