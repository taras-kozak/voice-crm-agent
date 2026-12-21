# Caddy with this project's Caddyfile inside the image: a deploy that changes the file makes a
# new image, and Compose then replaces the container. A file mounted from the checkout would
# stay the old one, because every deploy puts a new folder in the checkout's place.
FROM caddy:2.11.9
COPY Caddyfile /etc/caddy/Caddyfile
