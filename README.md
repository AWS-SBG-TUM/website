# awstum.de

Website of the AWS Student Builder Group at TUM.

## Setup

Requires Node 24.

```bash
npm install
npm run dev
```

## Contributing

1. Create a branch from `main`.
2. Run `npm run lint` and `npm run build`.
3. Open a pull request. It needs one approval.

Pages live in `src/routes`. The apply form is explained in [src/features/apply/README.md](src/features/apply/README.md). `src/routeTree.gen.ts` is generated: commit it, but do not edit it.

Never commit secrets or personal data. This repo is public.
