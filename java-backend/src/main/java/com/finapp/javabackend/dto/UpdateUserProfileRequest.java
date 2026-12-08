package com.finapp.javabackend.dto;

public record UpdateUserProfileRequest(
    String displayName,
    String profilePicture,
    String overviewLayout
) {
    public UpdateUserProfileRequest(String displayName, String profilePicture) {
        this(displayName, profilePicture, null);
    }
}
