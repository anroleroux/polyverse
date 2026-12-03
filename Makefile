# ============================================================
#  polyverse — single-file build (unframe method)
#
#  The composer (make/tpl.mk) inlines the reactive core and every
#  component into one script, then streams ui/layout.html and inlines
#  that script and the CSS into a single static ui/dist/index.html.
#  No bundler, no npm: make + awk + sed.
#
#    dev  offline. //online code is stripped, the Supabase script tag
#         is dropped, and the app runs from localStorage seeded by
#         ui/demo.js. Local preview; never needs secrets.
#    stg  online, env 0. Real Supabase backend; rows tagged staging.
#    prd  online, env 1. Real Supabase backend; rows tagged production.
#
#  stg and prd need SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (public
#  values — they ship in the built JS — but kept out of source).
#
#  Every build also takes the config editor: neoGraph's own browser-only
#  UI (its graph and settings views), built from a neoGraph checkout
#  (NEOGRAPH, default ../neograph) and copied to editor/index.html. Without
#  a checkout the build goes ahead and the editor says it is missing.
#
#  Served at anroleroux.co.za/polyverse. Routes are hash-based and every
#  URL is relative, so the build works from any path with no <base>.
# ============================================================

BUILD_DIR := ui/dist
SRC       := ui/layout.html
MAP       := make/web.map
COMPS     := $(wildcard ui/comps/*.js)
DEPS      := $(SRC) ui/layout.css ui/layout.js ui/reactivity.js ui/demo.js ui/favicon.svg $(COMPS) $(MAP) make/js.map make/js.dev.map

SUPABASE_URL ?=
SUPABASE_PUBLISHABLE_KEY ?=
NEOGRAPH ?= ../neograph

include make/tpl.mk

.PHONY: all dev stg prd clean editor

## editor — neoGraph's browser-only UI, as polyverse's config editor
editor:
	@if [ -f "$(NEOGRAPH)/ui/content/graph.js" ] && grep -q "neograph:ready" "$(NEOGRAPH)/ui/content/graph.js"; then \
		$(MAKE) --no-print-directory -s -C "$(NEOGRAPH)" uidev >/dev/null && \
		mkdir -p $(BUILD_DIR)/editor && \
		cp "$(NEOGRAPH)/ui/dist/index.html" $(BUILD_DIR)/editor/index.html && \
		echo "editor: neoGraph's UI from $(NEOGRAPH) → $(BUILD_DIR)/editor/index.html"; \
	else \
		rm -rf $(BUILD_DIR)/editor; \
		echo "editor: no neoGraph checkout with the embedded editor at $(NEOGRAPH); building without it" >&2; \
	fi

all: dev

## dev — offline single-file build, seeded from ui/demo.js
dev: $(DEPS) editor
	@mkdir -p $(BUILD_DIR)
	$(call compose,ui/layout.js,make/js.dev.map,$(BUILD_DIR)/index.js)
	@sed -i '/\/\/online-start/,/\/\/online-end/d; /\/\/online$$/d' $(BUILD_DIR)/index.js
	$(call compose,$(SRC),$(MAP),$(BUILD_DIR)/index.html)
	@sed -i '/<!--online-->/d' $(BUILD_DIR)/index.html
	@rm -f $(BUILD_DIR)/index.js
	@cp ui/favicon.svg $(BUILD_DIR)/
	@echo "dev: offline build → $(BUILD_DIR)/index.html"

# The online build, shared by stg and prd: no demo seed, Supabase config
# substituted. Fails loudly when the config is missing — shipping the
# literal placeholder would break every call at runtime.
define build_online
	@[ -n "$(SUPABASE_URL)" ] || { echo "SUPABASE_URL is not set (required for an online build)" >&2; exit 1; }
	@[ -n "$(SUPABASE_PUBLISHABLE_KEY)" ] || { echo "SUPABASE_PUBLISHABLE_KEY is not set (required for an online build)" >&2; exit 1; }
	@mkdir -p $(BUILD_DIR)
	$(call compose,ui/layout.js,make/js.map,$(BUILD_DIR)/index.js)
	@sed -i 's|__SUPABASE_URL__|$(SUPABASE_URL)|g; s|__SUPABASE_PUBLISHABLE_KEY__|$(SUPABASE_PUBLISHABLE_KEY)|g' $(BUILD_DIR)/index.js
	$(call compose,$(SRC),$(MAP),$(BUILD_DIR)/index.html)
	@sed -i 's| *<!--online-->||' $(BUILD_DIR)/index.html
	@rm -f $(BUILD_DIR)/index.js
	@cp ui/favicon.svg $(BUILD_DIR)/
endef

## stg — online, rows tagged env 0
stg: $(DEPS) editor
	$(build_online)
	@sed -i 's/\(var DB_ENV *= *\)1/\10/' $(BUILD_DIR)/index.html
	@echo "stg: online build (env 0) → $(BUILD_DIR)/index.html"

## prd — online, rows tagged env 1
prd: $(DEPS) editor
	$(build_online)
	@echo "prd: online build (env 1) → $(BUILD_DIR)/index.html"

## clean — remove the generated output
clean:
	@rm -rf $(BUILD_DIR)
