package com.finapp.javabackend.dto;

public record UserProfileDTO(
    Long id,
    String username,
    String email,
    String displayName,
    String profilePicture,
    String overviewLayout
) {
    public UserProfileDTO(
        Long id,
        String username,
        String email,
        String displayName,
        String profilePicture
    ) {
        this(id, username, email, displayName, profilePicture, "default");
    }
}
