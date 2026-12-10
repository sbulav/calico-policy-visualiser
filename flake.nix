{
  description = "Dev env for calico-policy-visualiser (Vite + React)";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs =
    {
      self,
      nixpkgs,
      flake-utils,
    }:
    flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        node = pkgs.nodejs_22;
        # Browsers for `npm run test:e2e`. Playwright's own downloads do not run on NixOS,
        # so keep @playwright/test and playwright-core in package.json at pkgs.playwright-driver.version.
        playwrightBrowsers = pkgs.playwright-driver.browsers;
      in
      {
        devShells.default = pkgs.mkShell {
          name = "calico-policy-visualiser";
          buildInputs = [
            node
            pkgs.gnumake
            pkgs.git
          ];

          shellHook = ''
            export NODE_ENV=development
            export BROWSER=none
            export PLAYWRIGHT_BROWSERS_PATH=${playwrightBrowsers}
            export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true

            echo "[calico-policy-visualiser] devshell ready."
            echo "  make init         # npm install"
            echo "  make dev          # http://localhost:5173"
            echo "  make test         # run tests"
            echo "  make build        # production build -> ./dist"
            echo "  make e2e          # build, then browser tests (Playwright)"
            echo "  make help         # all targets"
          '';
        };

        apps.dev = {
          type = "app";
          program = "${pkgs.writeShellScript "dev" ''
            set -euo pipefail
            npm install
            npm run dev
          ''}";
        };
      }
    );
}
