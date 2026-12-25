SHELL := /bin/bash
ENGINE := node engine/scripts/studio.cjs
DEMO := $(CURDIR)/output/demo

.PHONY: help setup demo test build app test-app check package
help:
	@echo "setup     Install pinned Node dependencies"
	@echo "demo      Render the 18-second silent example"
	@echo "test      Run CLI tests (no credentials)"
	@echo "build     Compile the macOS app"
	@echo "app       Build and open the macOS app"
	@echo "test-app  Test the bundled engine on macOS"
	@echo "check     Inspect the staged snapshot"
	@echo "package   Check and export a source archive from HEAD"

setup:
	npm --prefix engine ci --ignore-scripts --no-fund --no-audit

demo:
	@test -f "$(DEMO)/episode.json" || $(ENGINE) init "$(DEMO)"
	$(ENGINE) check "$(DEMO)" --silent
	$(ENGINE) render "$(DEMO)" --silent

test:
	npm --prefix engine test

build:
	./macos/build.sh

app: build
	open macos/Build/SciMotion.app

test-app: build
	node macos/Tests/verify.cjs macos/Build/SciMotion.app/Contents/Resources/worker.cjs

check:
	python3 tools/check_public.py
	python3 tools/test_public.py

package:
	./tools/package.sh SciMotion "$$(node -p 'require("./engine/package.json").version')"
