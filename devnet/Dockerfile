# Local devnet image, built from a checkout of starkware-libs/starknet-l1 (the build context).
# Same toolchain as the upstream Dockerfile, but it keeps cargo and the scripts so that
# scripts/devnet.sh runs as-is, and serves the API on 0.0.0.0 so `docker run -p` reaches it.
#
#   docker build -f devnet/Dockerfile -t spq-devnet-local ../starknet-l1
FROM rust:slim-bookworm@sha256:e7e97f5b70b6b2ddad4aa07a235d2cf56863618ea254483aebf9e93fbac6f3bc
WORKDIR /src
COPY . .
# Low-memory machines: the release build of the devnet crate peaks well under 10 GB with 4 jobs.
ENV CARGO_BUILD_JOBS=4
RUN cargo build --release --locked -p starknet-pq-devnet
RUN sed -i 's/--api-listen "127.0.0.1:/--api-listen "0.0.0.0:/' scripts/devnet.sh
ENV API_PORT=9545
EXPOSE 9545
ENTRYPOINT ["scripts/devnet.sh"]
CMD ["3"]
