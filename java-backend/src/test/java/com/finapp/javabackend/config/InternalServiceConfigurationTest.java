package com.finapp.javabackend.config;

import static org.junit.jupiter.api.Assertions.*;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestTemplate;

class InternalServiceConfigurationTest {
    @Test void sentJsonOverHttp11WithoutUpgradeAndRestrictedTheInternalTokenToConfiguredAuthority() throws Exception {
        var protocol = new AtomicReference<String>();
        var upgrade = new AtomicReference<String>();
        var token = new AtomicReference<String>();
        var body = new AtomicReference<String>();
        var first = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var second = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        com.sun.net.httpserver.HttpHandler handler = exchange -> {
            protocol.set(exchange.getProtocol());
            upgrade.set(exchange.getRequestHeaders().getFirst("Upgrade"));
            token.set(exchange.getRequestHeaders().getFirst("X-FinApp-Internal"));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = "ok".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        };
        first.createContext("/", handler);
        second.createContext("/", handler);
        first.start();
        second.start();
        try {
            String trusted = "http://127.0.0.1:" + first.getAddress().getPort();
            var client = new RestTemplate();
            new InternalServiceConfiguration().internalServiceToken("synthetic-internal-key", trusted).customize(client);
            assertEquals("ok", client.postForObject(trusted + "/api/simulate", "{\"years\":1}", String.class));
            assertEquals("HTTP/1.1", protocol.get());
            assertNull(upgrade.get());
            assertEquals("{\"years\":1}", body.get());
            assertEquals("synthetic-internal-key", token.get());
            client.getForObject("http://127.0.0.1:" + second.getAddress().getPort() + "/", String.class);
            assertNull(token.get());
        } finally {
            first.stop(0);
            second.stop(0);
        }
    }
}
