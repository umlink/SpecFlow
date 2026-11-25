proxy_pass http://krflow_api;
proxy_http_version 1.1;
proxy_set_header Host $http_host;
# The external gateway owns the public protocol and overwrites this header.
proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
# Overwrite caller-controlled forwarding headers; Fastify trusts only this proxy.
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header Connection "";
proxy_connect_timeout 3s;
proxy_send_timeout 30s;
proxy_next_upstream error timeout http_502 http_503 http_504;
proxy_next_upstream_tries 2;
proxy_request_buffering off;
proxy_buffering off;
