SHELL := /bin/bash

.PHONY: all clean build

all: build

build: clean
	mkdir -p dist/popup dist/content dist/background dist/icons
	cp src/manifest.json dist/manifest.json
	cp src/content/inspector.css dist/content/inspector.css
	cp src/popup/popup.css dist/popup/popup.css
	cp src/popup/popup.html dist/popup/popup.html
	# Copy icons first
	cp icons/icon16.png dist/icons/icon16.png
	cp icons/icon48.png dist/icons/icon48.png
	cp icons/icon128.png dist/icons/icon128.png
	npx esbuild src/popup/popup.ts \
		--bundle \
		--platform=browser \
		--target=es2020 \
		--minify \
		--outfile=dist/popup/popup.js \
		--alias:webextension-polyfill=webextension-polyfill
	npx esbuild src/content/content.ts \
		--bundle \
		--platform=browser \
		--target=es2020 \
		--minify \
		--outfile=dist/content/content.js \
		--alias:webextension-polyfill=webextension-polyfill
	npx esbuild src/background/background.ts \
		--bundle \
		--platform=browser \
		--target=es2020 \
		--minify \
		--outfile=dist/background/background.js \
		--alias:webextension-polyfill=webextension-polyfill
	@echo "Build complete!"

clean:
	rm -rf dist