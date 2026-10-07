# Run inside the supported Synology DSM 7.2 toolkit build environment.
include /env.mak
JS_DIR=src
JS_NAMESPACE=SYNO.SDS.App.FrameleafManager
.PHONY: all install clean
all:
	$(MAKE) -f Makefile.js.inc JSCompress JS_NAMESPACE="$(JS_NAMESPACE)" JS_DIR="$(JS_DIR)"
install: install_JSCompress
	install -m 644 style.css $(INSTALLDIR)/style.css
clean: clean_JSCompress
include Makefile.js.inc
