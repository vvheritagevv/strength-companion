PORT ?= 8000
.PHONY: serve
serve:
	python3 -m http.server $(PORT)
