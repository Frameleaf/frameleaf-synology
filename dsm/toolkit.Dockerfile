FROM scratch
ADD base_env-7.2.txz /
ADD ds.avoton-7.2.env.txz /
ADD ds.avoton-7.2.dev.txz /
COPY pkgscripts-ng /pkgscripts-ng
COPY native /inputs/native
COPY compile.sh /compile.sh
ENV PATH="/usr/bin:/bin:/usr/syno/bin"
CMD ["/usr/bin/bash", "/compile.sh"]
